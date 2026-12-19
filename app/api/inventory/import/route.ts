import { NextResponse } from "next/server";
import db from "@/lib/db";
import { getSessionUser, isOwner } from "@/lib/action-verification";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/inventory/import
// Body: { rows: [{ row?, name, category, buyingPrice, sellingPrice, stock, lowStockLevel? }] }
//
// OWNER ONLY. Adds new products and updates existing ones (matched by
// name, ignoring case). For existing products, the Excel stock is the
// new current stock, and any difference is logged as an adjustment.
//
// All rows are checked first. If ANY row is invalid, nothing is saved.

const MAX_ROWS = 5000;
const MAX_PRICE = 1_000_000;
const MAX_STOCK = 1_000_000;
const MAX_NAME_LENGTH = 100;
const MAX_CATEGORY_LENGTH = 50;

// Errors whose message is safe to show to the owner.
class ImportError extends Error {}

type CleanRow = {
  label: string;
  name: string;
  category: string;
  buyingPrice: number;
  sellingPrice: number;
  stock: number;
  lowStockLevel: number;
};

// Blank cells arrive as null/"" and must NOT silently become 0.
function readNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}

type RawRow = {
  row?: unknown;
  name?: unknown;
  category?: unknown;
  buyingPrice?: unknown;
  sellingPrice?: unknown;
  stock?: unknown;
  lowStockLevel?: unknown;
} | null;

function cleanRow(input: unknown, index: number): CleanRow | null {
  const raw = (typeof input === "object" ? input : null) as RawRow;
  const givenRow = Number(raw?.row);
  const rowNumber = Number.isInteger(givenRow) && givenRow > 0 ? givenRow : index + 2;
  const name = String(raw?.name ?? "").trim();

  if (!name) return null; // completely empty rows are skipped

  const label = `Row ${rowNumber} ("${name.slice(0, 40)}")`;

  if (name.length > MAX_NAME_LENGTH) {
    throw new ImportError(`${label}: product name is longer than ${MAX_NAME_LENGTH} characters.`);
  }

  const category = String(raw?.category ?? "").trim() || "Other";

  if (category.length > MAX_CATEGORY_LENGTH) {
    throw new ImportError(`${label}: category is longer than ${MAX_CATEGORY_LENGTH} characters.`);
  }

  const buyingPrice = readNumber(raw?.buyingPrice);
  const sellingPrice = readNumber(raw?.sellingPrice);
  const stock = readNumber(raw?.stock);
  const lowStock = readNumber(raw?.lowStockLevel);

  if (buyingPrice === null) throw new ImportError(`${label}: buying price is missing.`);
  if (sellingPrice === null) throw new ImportError(`${label}: selling price is missing.`);
  if (stock === null) throw new ImportError(`${label}: stock is missing.`);

  if (Number.isNaN(buyingPrice) || buyingPrice < 0 || buyingPrice > MAX_PRICE) {
    throw new ImportError(`${label}: buying price must be a number between 0 and ${MAX_PRICE.toLocaleString()}.`);
  }

  if (Number.isNaN(sellingPrice) || sellingPrice < 0 || sellingPrice > MAX_PRICE) {
    throw new ImportError(`${label}: selling price must be a number between 0 and ${MAX_PRICE.toLocaleString()}.`);
  }

  if (Number.isNaN(stock) || !Number.isInteger(stock) || stock < 0 || stock > MAX_STOCK) {
    throw new ImportError(`${label}: stock must be a whole number between 0 and ${MAX_STOCK.toLocaleString()}.`);
  }

  const lowStockLevel = lowStock === null || Number.isNaN(lowStock) ? 5 : lowStock;

  if (!Number.isInteger(lowStockLevel) || lowStockLevel < 0 || lowStockLevel > MAX_STOCK) {
    throw new ImportError(`${label}: low stock level must be a whole number.`);
  }

  return {
    label,
    name,
    category,
    buyingPrice: Math.round(buyingPrice * 100) / 100,
    sellingPrice: Math.round(sellingPrice * 100) / 100,
    stock,
    lowStockLevel,
  };
}

export async function POST(request: Request) {
  try {
    const user = await getSessionUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Please sign in again to continue." },
        { status: 401 }
      );
    }

    if (!isOwner(user)) {
      return NextResponse.json(
        { success: false, error: "Only the owner can import products from Excel." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const rawRows: unknown[] = Array.isArray(body.rows) ? body.rows : [];

    if (!rawRows.length) {
      return NextResponse.json(
        { success: false, error: "No inventory rows were supplied." },
        { status: 400 }
      );
    }

    if (rawRows.length > MAX_ROWS) {
      return NextResponse.json(
        { success: false, error: `The Excel file contains too many rows. Maximum is ${MAX_ROWS.toLocaleString()}.` },
        { status: 400 }
      );
    }

    // 1. Check every row before touching the database.
    const rows: CleanRow[] = [];
    const seenNames = new Map<string, string>();

    rawRows.forEach((raw, index) => {
      const row = cleanRow(raw, index);
      if (!row) return;

      const key = row.name.toLowerCase();
      const firstLabel = seenNames.get(key);

      if (firstLabel) {
        throw new ImportError(`${row.label} is a duplicate of ${firstLabel}. Each product can appear only once.`);
      }

      seenNames.set(key, row.label);
      rows.push(row);
    });

    if (!rows.length) {
      throw new ImportError("No product rows were found. Make sure the sheet has a Product Name column.");
    }

    // 2. Save everything in one transaction.
    const findProduct = db.prepare(
      "SELECT id, stock FROM products WHERE LOWER(name) = LOWER(?) LIMIT 1"
    );
    const insertProduct = db.prepare(`
      INSERT INTO products (name, category, buying_price, selling_price, stock, low_stock_level)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const updateProduct = db.prepare(`
      UPDATE products
      SET category = ?, buying_price = ?, selling_price = ?, stock = ?, low_stock_level = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);
    const insertMovement = db.prepare(`
      INSERT INTO stock_movements (product_id, user_id, type, quantity, note)
      VALUES (?, ?, ?, ?, ?)
    `);

    const result = db.transaction(() => {
      let created = 0;
      let updated = 0;

      for (const row of rows) {
        const existing = findProduct.get(row.name) as { id: number; stock: number } | undefined;

        if (!existing) {
          const inserted = insertProduct.run(
            row.name,
            row.category,
            row.buyingPrice,
            row.sellingPrice,
            row.stock,
            row.lowStockLevel
          );

          insertMovement.run(
            Number(inserted.lastInsertRowid),
            user.id,
            "INITIAL_STOCK",
            row.stock,
            "Imported from Excel"
          );

          created++;
        } else {
          const difference = row.stock - Number(existing.stock);

          updateProduct.run(
            row.category,
            row.buyingPrice,
            row.sellingPrice,
            row.stock,
            row.lowStockLevel,
            existing.id
          );

          if (difference !== 0) {
            insertMovement.run(
              existing.id,
              user.id,
              difference > 0 ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT",
              Math.abs(difference),
              "Stock set from Excel import"
            );
          }

          updated++;
        }
      }

      return { imported: created + updated, created, updated };
    })();

    return NextResponse.json({
      success: true,
      ...result,
      message: `${result.imported} products imported (${result.created} new, ${result.updated} updated).`,
    });
  } catch (error) {
    if (error instanceof ImportError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }

    console.error("Inventory Excel import error:", error);

    return NextResponse.json(
      { success: false, error: "Excel import failed. Nothing was saved." },
      { status: 500 }
    );
  }
}
