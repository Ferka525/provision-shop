import { cookies } from "next/headers";
import crypto from "crypto";
import db from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SaleItem = {
  productId: number;
  quantity: number;
};

type SaleRequest = {
  paymentMethod: string;
  items: SaleItem[];
};

// Errors with messages that are safe to show to shop staff.
class SaleError extends Error {}

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// Find the logged-in, active user from the shop_session cookie.
// Returns null if there is no valid session.
async function getSessionUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get("shop_session")?.value;

  if (!token) return null;

  const session = db
    .prepare(
      `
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
      `
    )
    .get(hashSessionToken(token)) as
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
    const user = await getSessionUser();

    if (!user) {
      return Response.json(
        { success: false, error: "Please sign in again to complete this sale." },
        { status: 401 }
      );
    }

    const body = (await request.json()) as SaleRequest;

    // Any userId sent by the browser is ignored on purpose.
    // The staff member is always the logged-in user.
    const userId = user.id;
    const paymentMethod = body.paymentMethod;
    const items = body.items;

    if (!paymentMethod) {
      return Response.json(
        { success: false, error: "Payment method is required." },
        { status: 400 }
      );
    }

    const allowedPaymentMethods = ["Cash", "MoMo", "Credit"];

    if (!allowedPaymentMethods.includes(paymentMethod)) {
      return Response.json(
        { success: false, error: "Invalid payment method." },
        { status: 400 }
      );
    }

    if (!Array.isArray(items) || items.length === 0) {
      return Response.json(
        { success: false, error: "The sale must contain at least one product." },
        { status: 400 }
      );
    }

    // Combine repeated lines for the same product so the stock
    // check uses the full quantity being sold.
    const quantities = new Map<number, number>();

    for (const item of items) {
      if (!Number.isInteger(item?.productId)) {
        return Response.json(
          { success: false, error: "Invalid product ID." },
          { status: 400 }
        );
      }

      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        return Response.json(
          { success: false, error: "Invalid product quantity." },
          { status: 400 }
        );
      }

      quantities.set(
        item.productId,
        (quantities.get(item.productId) ?? 0) + item.quantity
      );
    }

    const getProduct = db.prepare(
      `
      SELECT
        id,
        name,
        buying_price,
        selling_price,
        stock
      FROM products
      WHERE id = ?
      `
    );

    const insertSale = db.prepare(
      `
      INSERT INTO sales (
        user_id,
        payment_method,
        total
      )
      VALUES (?, ?, ?)
      `
    );

    const insertSaleItem = db.prepare(
      `
      INSERT INTO sale_items (
        sale_id,
        product_id,
        quantity,
        unit_price,
        buying_price
      )
      VALUES (?, ?, ?, ?, ?)
      `
    );

    const reduceStock = db.prepare(
      `
      UPDATE products
      SET
        stock = stock - ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `
    );

    const insertStockMovement = db.prepare(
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
    );

    // Same daily numbering the receipt route uses.
    const getDailySaleNumber = db.prepare(
      `
      SELECT COUNT(*) AS number
      FROM sales
      WHERE date(created_at, 'localtime') = (
          SELECT date(created_at, 'localtime') FROM sales WHERE id = ?
        )
        AND id <= ?
      `
    );

    const createSale = db.transaction(() => {
      let total = 0;

      const saleProducts: {
        id: number;
        name: string;
        buying_price: number;
        selling_price: number;
        stock: number;
        quantity: number;
      }[] = [];

      for (const [productId, quantity] of quantities) {
        const product = getProduct.get(productId) as
          | {
              id: number;
              name: string;
              buying_price: number;
              selling_price: number;
              stock: number;
            }
          | undefined;

        if (!product) {
          throw new SaleError(`Product with ID ${productId} was not found.`);
        }

        if (product.stock < quantity) {
          throw new SaleError(
            `Not enough stock for ${product.name}. Only ${product.stock} left.`
          );
        }

        total += product.selling_price * quantity;

        saleProducts.push({ ...product, quantity });
      }

      const saleResult = insertSale.run(userId, paymentMethod, total);
      const saleId = Number(saleResult.lastInsertRowid);

      for (const product of saleProducts) {
        insertSaleItem.run(
          saleId,
          product.id,
          product.quantity,
          product.selling_price,
          product.buying_price
        );

        reduceStock.run(product.quantity, product.id);

        insertStockMovement.run(
          product.id,
          userId,
          "SALE",
          -product.quantity,
          saleId,
          `Stock reduced by sale S-${saleId}`
        );
      }

      const daily = getDailySaleNumber.get(saleId, saleId) as { number: number };

      return {
        saleId,
        dailySaleNumber: daily.number,
        total,
        paymentMethod,
        userId,
        staffName: user.name,
      };
    });

    const sale = createSale();

    return Response.json({
      success: true,
      sale,
    });
  } catch (error) {
    console.error("Failed to create sale:", error);

    // Only show messages written for staff. Anything unexpected
    // gets a generic message; the real error stays in the terminal.
    const message =
      error instanceof SaleError ? error.message : "Failed to create sale.";

    return Response.json(
      { success: false, error: message },
      { status: error instanceof SaleError ? 400 : 500 }
    );
  }
}