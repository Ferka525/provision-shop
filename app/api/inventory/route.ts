import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import crypto from "crypto";
import db from "@/lib/db";
import * as XLSX from "xlsx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Sanity limits so a typo (an extra zero, 1e308) cannot wreck totals.
const MAX_PRICE = 1_000_000;
const MAX_RECEIVE_QUANTITY = 100_000;
const MAX_STOCK = 1_000_000;

// ============================================================
// POST /api/inventory
//
// Supported actions:
//
// 1. Add product
// {
//   action: "add",
//   name,
//   category,
//   buyingPrice,
//   sellingPrice,
//   stock,
//   lowStockLevel
// }
//
// 2. Receive stock
// {
//   action: "receive",
//   productId,
//   quantity,
//   buyingPrice,
//   sellingPrice,
//   note
// }
// ============================================================


type ExcelImportRow = {
  rowNumber: number;
  name: string;
  category: string;
  buyingPrice: number;
  sellingPrice: number;
  stock: number;
};

function parseExcelNumber(value: unknown): number {
  if (typeof value === "number") return value;

  if (typeof value === "string") {
    const cleaned = value.replace(/,/g, "").replace(/GH₵/gi, "").trim();
    if (!cleaned) return NaN;
    return Number(cleaned);
  }

  return Number(value);
}

function parseExcelImportRows(buffer: Buffer): ExcelImportRow[] {
  const workbook = XLSX.read(buffer, {
    type: "buffer",
    cellDates: false,
  });

  const sheetName = workbook.SheetNames[0];

  if (!sheetName) {
    throw new Error("The Excel file does not contain a worksheet.");
  }

  const worksheet = workbook.Sheets[sheetName];

  if (!worksheet) {
    throw new Error("The first worksheet could not be read.");
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: "",
    raw: true,
  });

  if (rows.length === 0) {
    throw new Error("The Excel sheet is empty.");
  }

  const requiredHeaders = [
    "Product Name",
    "Category",
    "Buying Price (GH₵)",
    "Selling Price (GH₵)",
    "Current Stock",
  ];

  const actualHeaders = Object.keys(rows[0]);

  const missingHeaders = requiredHeaders.filter(
    (header) => !actualHeaders.includes(header)
  );

  if (missingHeaders.length > 0) {
    throw new Error(
      `Invalid Excel template. Missing column(s): ${missingHeaders.join(", ")}.`
    );
  }

  const parsed: ExcelImportRow[] = [];
  const errors: string[] = [];
  const seenNames = new Set<string>();

  rows.forEach((row, index) => {
    const rowNumber = index + 2;

    const rawName = String(row["Product Name"] ?? "").trim();
    const rawCategory = String(row["Category"] ?? "").trim();

    // Completely blank rows are ignored.
    if (
      !rawName &&
      !rawCategory &&
      String(row["Buying Price (GH₵)"] ?? "").trim() === "" &&
      String(row["Selling Price (GH₵)"] ?? "").trim() === "" &&
      String(row["Current Stock"] ?? "").trim() === ""
    ) {
      return;
    }

    // Ignore the template's instruction marker if it accidentally remains
    // below the product table. Any other row with no product name is invalid.
    const normalizedName = rawName.toUpperCase();
    if (
      normalizedName === "IMPORT INSTRUCTIONS" ||
      normalizedName === "INSTRUCTIONS"
    ) {
      return;
    }

    if (!rawName) {
      errors.push(`Row ${rowNumber}: Product Name is required.`);
      return;
    }

    const canonicalName = rawName.toLowerCase();

    if (seenNames.has(canonicalName)) {
      errors.push(
        `Row ${rowNumber}: "${rawName}" appears more than once in the Excel file.`
      );
      return;
    }

    seenNames.add(canonicalName);

    const buyingPrice = parseExcelNumber(row["Buying Price (GH₵)"]);
    const sellingPrice = parseExcelNumber(row["Selling Price (GH₵)"]);
    const stock = parseExcelNumber(row["Current Stock"]);

    if (!Number.isFinite(buyingPrice) || buyingPrice < 0) {
      errors.push(
        `Row ${rowNumber}: Buying Price must be a valid number greater than or equal to 0.`
      );
      return;
    }

    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      errors.push(
        `Row ${rowNumber}: Selling Price must be a valid number greater than or equal to 0.`
      );
      return;
    }

    if (!Number.isInteger(stock) || stock < 0) {
      errors.push(
        `Row ${rowNumber}: Current Stock must be a whole number greater than or equal to 0.`
      );
      return;
    }

    parsed.push({
      rowNumber,
      name: rawName,
      category: rawCategory || "Other",
      buyingPrice,
      sellingPrice,
      stock,
    });
  });

  if (errors.length > 0) {
    throw new Error(
      `Excel validation failed:\n${errors.slice(0, 20).join("\n")}${
        errors.length > 20
          ? `\n...and ${errors.length - 20} more error(s).`
          : ""
      }`
    );
  }

  if (parsed.length === 0) {
    throw new Error("No valid product rows were found in the Excel file.");
  }

  return parsed;
}

// Find the logged-in, active user from the shop_session cookie.
// Returns null if there is no valid session.
async function getSessionUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get("shop_session")?.value;

  if (!token) return null;

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

  const session = db
    .prepare(`
      SELECT
        users.id,
        users.name,
        users.role,
        users.active,
        sessions.expires_at
      FROM sessions
      INNER JOIN users
        ON users.id = sessions.user_id
      WHERE sessions.token_hash = ?
      LIMIT 1
    `)
    .get(tokenHash) as
    | {
        id: number;
        name: string;
        role: string;
        active: number;
        expires_at: string;
      }
    | undefined;

  if (!session) return null;

  const expirationTime = new Date(session.expires_at).getTime();

  if (Number.isNaN(expirationTime) || expirationTime <= Date.now()) {
    return null;
  }

  if (Number(session.active) !== 1) return null;

  return { id: session.id, name: session.name, role: session.role };
}

export async function POST(request: Request) {
  try {
    // Every inventory change must come from a logged-in user.
    // The staff member recorded on stock movements is always
    // this user, never a userId sent by the browser.
    const sessionUser = await getSessionUser();

    if (!sessionUser) {
      return NextResponse.json(
        {
          success: false,
          error: "Please sign in again to continue.",
        },
        { status: 401 }
      );
    }

    const contentType = request.headers.get("content-type") || "";

    // ========================================================
    // EXCEL IMPORT
    // ========================================================
    //
    // Excel imports use multipart/form-data so the browser can
    // upload the .xlsx file directly. The existing JSON actions
    // below remain unchanged.
    //
    if (contentType.toLowerCase().includes("multipart/form-data")) {
      const formData = await request.formData();
      const action = String(formData.get("action") || "");

      if (action !== "import-excel") {
        return NextResponse.json(
          {
            success: false,
            error: "Invalid inventory import action.",
          },
          { status: 400 }
        );
      }

      // Bulk imports can change prices and stock for every product,
      // so they are owner only.
      if (String(sessionUser.role).toLowerCase() !== "owner") {
        return NextResponse.json(
          {
            success: false,
            error: "Only the owner can import products from Excel.",
          },
          { status: 403 }
        );
      }

      const fileValue = formData.get("file");

      if (!(fileValue instanceof File)) {
        return NextResponse.json(
          {
            success: false,
            error: "Please select an Excel file to import.",
          },
          { status: 400 }
        );
      }

      if (!fileValue.name.toLowerCase().endsWith(".xlsx")) {
        return NextResponse.json(
          {
            success: false,
            error: "Only .xlsx Excel files are supported.",
          },
          { status: 400 }
        );
      }

      const userIdNumber = sessionUser.id;

      const MAX_IMPORT_SIZE = 10 * 1024 * 1024;

      if (fileValue.size > MAX_IMPORT_SIZE) {
        return NextResponse.json(
          {
            success: false,
            error: "The Excel file is too large. Maximum size is 10 MB.",
          },
          { status: 400 }
        );
      }

      try {
        const buffer = Buffer.from(await fileValue.arrayBuffer());
        const importRows = parseExcelImportRows(buffer);

        const importProducts = db.transaction((rows: ExcelImportRow[]) => {
          let added = 0;
          let updated = 0;
          let unchanged = 0;
          let stockAdjusted = 0;

          const insertProduct = db.prepare(`
            INSERT INTO products (
              name,
              category,
              buying_price,
              selling_price,
              stock,
              low_stock_level
            )
            VALUES (?, ?, ?, ?, ?, ?)
          `);

          const insertMovement = db.prepare(`
            INSERT INTO stock_movements (
              product_id,
              user_id,
              type,
              quantity,
              reference_id,
              note
            )
            VALUES (?, ?, ?, ?, ?, ?)
          `);

          const updateProduct = db.prepare(`
            UPDATE products
            SET
              category = ?,
              buying_price = ?,
              selling_price = ?,
              stock = ?,
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `);

          const findProduct = db.prepare(`
            SELECT
              id,
              name,
              category,
              buying_price,
              selling_price,
              stock
            FROM products
            WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))
            LIMIT 1
          `);

          for (const row of rows) {
            const existing = findProduct.get(row.name) as
              | {
                  id: number;
                  name: string;
                  category: string;
                  buying_price: number;
                  selling_price: number;
                  stock: number;
                }
              | undefined;

            if (!existing) {
              const result = insertProduct.run(
                row.name,
                row.category,
                row.buyingPrice,
                row.sellingPrice,
                row.stock,
                5
              );

              const productId = Number(result.lastInsertRowid);

              if (row.stock > 0) {
                insertMovement.run(
                  productId,
                  userIdNumber,
                  "INITIAL_STOCK",
                  row.stock,
                  null,
                  `Excel import: ${fileValue.name}`
                );
              }

              added += 1;
              continue;
            }

            const stockDifference = row.stock - Number(existing.stock);

            const sameDetails =
              existing.category === row.category &&
              Number(existing.buying_price) === row.buyingPrice &&
              Number(existing.selling_price) === row.sellingPrice &&
              Number(existing.stock) === row.stock;

            updateProduct.run(
              row.category,
              row.buyingPrice,
              row.sellingPrice,
              row.stock,
              existing.id
            );

            if (stockDifference !== 0) {
              insertMovement.run(
                existing.id,
                userIdNumber,
                stockDifference > 0 ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT",
                Math.abs(stockDifference),
                null,
                `Excel import stock reconciliation: ${fileValue.name}`
              );

              stockAdjusted += 1;
            }

            if (sameDetails) {
              unchanged += 1;
            } else {
              updated += 1;
            }
          }

          return {
            added,
            updated,
            unchanged,
            stockAdjusted,
            totalRows: rows.length,
          };
        });

        return NextResponse.json({
          success: true,
          message: "Excel inventory import completed successfully.",
          fileName: fileValue.name,
          ...importProducts,
        });
      } catch (error) {
        console.error("Excel inventory import error:", error);

        return NextResponse.json(
          {
            success: false,
            error:
              error instanceof Error
                ? error.message
                : "The Excel file could not be imported.",
          },
          { status: 400 }
        );
      }
    }

    const body = await request.json();

    const action = body.action;

    // The staff/owner responsible is always the logged-in user.
    const userIdNumber = sessionUser.id;

    // ========================================================
    // ADD PRODUCT
    // ========================================================

    if (action === "add") {
      const {
        name,
        category,
        buyingPrice,
        sellingPrice,
        stock,
        lowStockLevel,
        userId,
      } = body;

      // -----------------------------
      // Validation
      // -----------------------------

      if (!name || !String(name).trim()) {
        return NextResponse.json(
          {
            success: false,
            error: "Product name is required.",
          },
          { status: 400 }
        );
      }

      const buyPrice = Number(buyingPrice);
      const sellPrice = Number(sellingPrice);
      const initialStock = Number(stock) || 0;
      const minimumStock = Number(lowStockLevel) || 5;

      if (!Number.isFinite(buyPrice) || buyPrice < 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Please enter a valid buying price.",
          },
          { status: 400 }
        );
      }

      if (!Number.isFinite(sellPrice) || sellPrice < 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Please enter a valid selling price.",
          },
          { status: 400 }
        );
      }

      if (!Number.isFinite(initialStock) || initialStock < 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Initial stock cannot be negative.",
          },
          { status: 400 }
        );
      }

      if (!Number.isFinite(minimumStock) || minimumStock < 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Low stock level cannot be negative.",
          },
          { status: 400 }
        );
      }

      const productName = String(name).trim();
      const productCategory =
        String(category || "Other").trim() || "Other";

      if (productName.length > 100) {
        return NextResponse.json(
          { success: false, error: "Product name must be 100 characters or fewer." },
          { status: 400 }
        );
      }

      if (productCategory.length > 50) {
        return NextResponse.json(
          { success: false, error: "Category must be 50 characters or fewer." },
          { status: 400 }
        );
      }

      if (buyPrice > MAX_PRICE || sellPrice > MAX_PRICE) {
        return NextResponse.json(
          { success: false, error: `Prices cannot be more than GH₵${MAX_PRICE.toLocaleString()}.` },
          { status: 400 }
        );
      }

      if (!Number.isInteger(initialStock) || initialStock > MAX_STOCK) {
        return NextResponse.json(
          { success: false, error: `Initial stock must be a whole number up to ${MAX_STOCK.toLocaleString()}.` },
          { status: 400 }
        );
      }

      if (!Number.isInteger(minimumStock) || minimumStock > MAX_STOCK) {
        return NextResponse.json(
          { success: false, error: "Low stock level must be a whole number." },
          { status: 400 }
        );
      }

      // -----------------------------
      // Check duplicate product
      // -----------------------------

      const existingProduct = db
        .prepare(
          `
          SELECT id
          FROM products
          WHERE LOWER(name) = LOWER(?)
          LIMIT 1
          `
        )
        .get(productName) as
        | { id: number }
        | undefined;

      if (existingProduct) {
        return NextResponse.json(
          {
            success: false,
            error:
              "A product with this name already exists.",
          },
          { status: 409 }
        );
      }

      // ======================================================
      // Product + initial stock movement
      // are saved in one transaction.
      // ======================================================

      const addProduct = db.transaction(() => {
        const productResult = db
          .prepare(
            `
            INSERT INTO products (
              name,
              category,
              buying_price,
              selling_price,
              stock,
              low_stock_level
            )
            VALUES (?, ?, ?, ?, ?, ?)
            `
          )
          .run(
            productName,
            productCategory,
            Math.round(buyPrice * 100) / 100,
            Math.round(sellPrice * 100) / 100,
            initialStock,
            minimumStock
          );

        const productId = Number(
          productResult.lastInsertRowid
        );

        // Only create a movement if initial stock
        // was actually supplied.
        if (initialStock > 0) {
          db.prepare(
            `
            INSERT INTO stock_movements (
              product_id,
              user_id,
              type,
              quantity,
              reference_id,
              note
            )
            VALUES (?, ?, ?, ?, ?, ?)
            `
          ).run(
            productId,
            userIdNumber,
            "INITIAL_STOCK",
            initialStock,
            null,
            "Initial stock"
          );
        }

        return productId;
      });

      const productId = addProduct();

      return NextResponse.json({
        success: true,
        message: "Product added successfully.",
        product: {
          id: productId,
          name: productName,
          category: productCategory,
          buying_price: buyPrice,
          selling_price: sellPrice,
          stock: initialStock,
          low_stock_level: minimumStock,
        },
        userId: userIdNumber,
      });
    }

    // ========================================================
    // RECEIVE STOCK
    // ========================================================

    if (action === "receive") {
      const {
        productId,
        quantity,
        buyingPrice,
        sellingPrice,
        note,
      } = body;

      const id = Number(productId);
      const qty = Number(quantity);

      // -----------------------------
      // Validation
      // -----------------------------

      if (!Number.isInteger(id) || id <= 0) {
        return NextResponse.json(
          {
            success: false,
            error: "A valid product is required.",
          },
          { status: 400 }
        );
      }

      if (!Number.isInteger(qty) || qty <= 0) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Stock quantity must be a whole number greater than zero.",
          },
          { status: 400 }
        );
      }

      if (qty > MAX_RECEIVE_QUANTITY) {
        return NextResponse.json(
          {
            success: false,
            error: `You can receive at most ${MAX_RECEIVE_QUANTITY.toLocaleString()} units at a time.`,
          },
          { status: 400 }
        );
      }

      // -----------------------------
      // Get current product
      // -----------------------------

      const product = db
        .prepare(
          `
          SELECT
            id,
            name,
            category,
            buying_price,
            selling_price,
            stock,
            low_stock_level
          FROM products
          WHERE id = ?
          LIMIT 1
          `
        )
        .get(id) as
        | {
            id: number;
            name: string;
            category: string;
            buying_price: number;
            selling_price: number;
            stock: number;
            low_stock_level: number;
          }
        | undefined;

      if (!product) {
        return NextResponse.json(
          {
            success: false,
            error: "Product not found.",
          },
          { status: 404 }
        );
      }

      // -----------------------------
      // Prices
      // -----------------------------

      const newBuyingPrice =
        buyingPrice !== undefined &&
        buyingPrice !== null &&
        buyingPrice !== ""
          ? Number(buyingPrice)
          : Number(product.buying_price);

      const newSellingPrice =
        sellingPrice !== undefined &&
        sellingPrice !== null &&
        sellingPrice !== ""
          ? Number(sellingPrice)
          : Number(product.selling_price);

      if (
        !Number.isFinite(newBuyingPrice) ||
        newBuyingPrice < 0
      ) {
        return NextResponse.json(
          {
            success: false,
            error: "Invalid buying price.",
          },
          { status: 400 }
        );
      }

      if (
        !Number.isFinite(newSellingPrice) ||
        newSellingPrice < 0
      ) {
        return NextResponse.json(
          {
            success: false,
            error: "Invalid selling price.",
          },
          { status: 400 }
        );
      }

      if (newBuyingPrice > MAX_PRICE || newSellingPrice > MAX_PRICE) {
        return NextResponse.json(
          {
            success: false,
            error: `Prices cannot be more than GH₵${MAX_PRICE.toLocaleString()}.`,
          },
          { status: 400 }
        );
      }

      // Price changes are owner only. Staff can receive stock, but any
      // attempt to change a price is refused (not silently ignored), so
      // nobody is left thinking a new price was saved.
      const buyingPriceChanged =
        Math.abs(newBuyingPrice - Number(product.buying_price)) > 0.0001;
      const sellingPriceChanged =
        Math.abs(newSellingPrice - Number(product.selling_price)) > 0.0001;

      if (
        (buyingPriceChanged || sellingPriceChanged) &&
        String(sessionUser.role).toLowerCase() !== "owner"
      ) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Only the owner can change prices. Receive the stock without changing the price, and ask the owner to update it.",
          },
          { status: 403 }
        );
      }

      // Record owner price changes in the stock history.
      const priceChanges: string[] = [];

      if (buyingPriceChanged) {
        priceChanges.push(
          `Buying price GH₵${Number(product.buying_price).toFixed(2)} → GH₵${newBuyingPrice.toFixed(2)}`
        );
      }

      if (sellingPriceChanged) {
        priceChanges.push(
          `Selling price GH₵${Number(product.selling_price).toFixed(2)} → GH₵${newSellingPrice.toFixed(2)}`
        );
      }

      const baseNote =
        String(note ?? "").trim().slice(0, 200) || `Received ${qty} units`;

      const movementNote = [baseNote, ...priceChanges].join(" · ");

      const oldStock = Number(product.stock) || 0;
      const newStock = oldStock + qty;

      // ======================================================
      // Update product + record stock movement atomically
      // ======================================================

      const receiveStock = db.transaction(() => {
        db.prepare(
          `
          UPDATE products
          SET
            stock = ?,
            buying_price = ?,
            selling_price = ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
          `
        ).run(
          newStock,
          newBuyingPrice,
          newSellingPrice,
          id
        );

        db.prepare(
          `
          INSERT INTO stock_movements (
            product_id,
            user_id,
            type,
            quantity,
            reference_id,
            note
          )
          VALUES (?, ?, ?, ?, ?, ?)
          `
        ).run(
          id,
          userIdNumber,
          "RECEIVED",
          qty,
          null,
          movementNote
        );
      });

      receiveStock();

      return NextResponse.json({
        success: true,
        message: "Stock received successfully.",

        product: {
          id: product.id,
          name: product.name,
        },

        oldStock,

        quantityReceived: qty,

        newStock,

        buyingPrice: newBuyingPrice,

        sellingPrice: newSellingPrice,
        priceChanged: priceChanges.length > 0,
        userId: userIdNumber,
      });
    }

    // ========================================================
    // ADJUST STOCK
    // ========================================================

    if (action === "adjust") {
      const {
        productId,
        quantity,
        adjustmentType,
        reason,
        note,
      } = body;

      const id = Number(productId);
      const qty = Number(quantity);
      const direction = String(adjustmentType || "").toUpperCase();
      // A real reason is required. No silent default.
      const adjustmentReason = String(reason ?? "").trim().slice(0, 120);

      if (!Number.isInteger(id) || id <= 0) {
        return NextResponse.json(
          {
            success: false,
            error: "A valid product is required.",
          },
          { status: 400 }
        );
      }

      if (!Number.isInteger(qty) || qty <= 0) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Adjustment quantity must be a whole number greater than zero.",
          },
          { status: 400 }
        );
      }

      if (qty > MAX_RECEIVE_QUANTITY) {
        return NextResponse.json(
          {
            success: false,
            error: `You can adjust at most ${MAX_RECEIVE_QUANTITY.toLocaleString()} units at a time.`,
          },
          { status: 400 }
        );
      }

      if (direction !== "INCREASE" && direction !== "DECREASE") {
        return NextResponse.json(
          {
            success: false,
            error: "Choose whether stock should increase or decrease.",
          },
          { status: 400 }
        );
      }

      if (!adjustmentReason) {
        return NextResponse.json(
          {
            success: false,
            error: "An adjustment reason is required.",
          },
          { status: 400 }
        );
      }

      // "Other" on its own explains nothing. The staff member must
      // type what actually happened.
      if (
        adjustmentReason.toLowerCase() === "other" ||
        adjustmentReason.length < 3
      ) {
        return NextResponse.json(
          {
            success: false,
            error: "Please type a short explanation for this adjustment.",
          },
          { status: 400 }
        );
      }

      const product = db
        .prepare(
          `
          SELECT id, name, stock
          FROM products
          WHERE id = ?
          LIMIT 1
          `
        )
        .get(id) as
        | {
            id: number;
            name: string;
            stock: number;
          }
        | undefined;

      if (!product) {
        return NextResponse.json(
          {
            success: false,
            error: "Product not found.",
          },
          { status: 404 }
        );
      }

      const oldStock = Number(product.stock) || 0;
      const newStock =
        direction === "INCREASE"
          ? oldStock + qty
          : oldStock - qty;

      if (newStock < 0) {
        return NextResponse.json(
          {
            success: false,
            error: `Cannot reduce ${product.name} below zero stock. Current stock is ${oldStock}.`,
          },
          { status: 400 }
        );
      }

      const movementType =
        direction === "INCREASE"
          ? "ADJUSTMENT_IN"
          : "ADJUSTMENT_OUT";

      const movementNote = [
        adjustmentReason,
        note ? String(note).trim() : "",
      ]
        .filter(Boolean)
        .join(" · ");

      const adjustStock = db.transaction(() => {
        db.prepare(
          `
          UPDATE products
          SET stock = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
          `
        ).run(newStock, id);

        db.prepare(
          `
          INSERT INTO stock_movements (
            product_id,
            user_id,
            type,
            quantity,
            reference_id,
            note
          )
          VALUES (?, ?, ?, ?, ?, ?)
          `
        ).run(
          id,
          userIdNumber,
          movementType,
          qty,
          null,
          movementNote
        );
      });

      adjustStock();

      return NextResponse.json({
        success: true,
        message: "Stock adjusted successfully.",
        product: {
          id: product.id,
          name: product.name,
        },
        adjustmentType: direction,
        reason: adjustmentReason,
        oldStock,
        quantityAdjusted: qty,
        newStock,
        userId: userIdNumber,
      });
    }

    // ========================================================
    // INVALID ACTION
    // ========================================================

    return NextResponse.json(
      {
        success: false,
        error: "Invalid inventory action.",
      },
      { status: 400 }
    );
  } catch (error) {
    console.error(
      "Inventory API error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          "An unexpected inventory error occurred.",
      },
      { status: 500 }
    );
  }
}