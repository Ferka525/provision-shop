import { cookies } from "next/headers";
import crypto from "crypto";
import db from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hashSessionToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function getAuthenticatedUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get("shop_session")?.value;

  if (!token) return null;

  const tokenHash = hashSessionToken(token);

  const session = db
    .prepare(
      `
      SELECT
        sessions.user_id,
        sessions.expires_at,
        users.name,
        users.role,
        users.active
      FROM sessions
      INNER JOIN users
        ON users.id = sessions.user_id
      WHERE sessions.token_hash = ?
      LIMIT 1
      `
    )
    .get(tokenHash) as
    | {
        user_id: number;
        expires_at: string;
        name: string;
        role: string;
        active: number;
      }
    | undefined;

  if (!session) return null;

  const expirationTime = new Date(session.expires_at).getTime();

  if (Number.isNaN(expirationTime) || expirationTime <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }

  if (!session.active) return null;

  return session;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser();

    if (!user) {
      return Response.json(
        { success: false, error: "Authentication required." },
        { status: 401 }
      );
    }

    const { id } = await context.params;
    const saleId = Number(id);

    if (!Number.isInteger(saleId) || saleId <= 0) {
      return Response.json(
        { success: false, error: "Invalid sale number." },
        { status: 400 }
      );
    }

    const sale = db
      .prepare(
        `
        SELECT
          sales.id,
          (
            SELECT COUNT(*)
            FROM sales s2
            WHERE date(s2.created_at, 'localtime') = date(sales.created_at, 'localtime')
              AND s2.id <= sales.id
          ) AS daily_sale_number,
          sales.payment_method,
          sales.total,
          sales.created_at,
          COALESCE(users.name, 'Unknown') AS staff
        FROM sales
        LEFT JOIN users
          ON users.id = sales.user_id
        WHERE sales.id = ?
        LIMIT 1
        `
      )
      .get(saleId) as
      | {
          id: number;
          daily_sale_number: number;
          payment_method: string;
          total: number;
          created_at: string;
          staff: string;
        }
      | undefined;

    if (!sale) {
      return Response.json(
        { success: false, error: "Sale not found." },
        { status: 404 }
      );
    }

    const items = db
      .prepare(
        `
        SELECT
          sale_items.product_id,
          sale_items.quantity,
          sale_items.unit_price,
          products.name AS product_name,
          products.category AS product_category
        FROM sale_items
        INNER JOIN products
          ON products.id = sale_items.product_id
        WHERE sale_items.sale_id = ?
        ORDER BY sale_items.id ASC
        `
      )
      .all(saleId) as Array<{
        product_id: number;
        quantity: number;
        unit_price: number;
        product_name: string;
        product_category: string;
      }>;

    const settings = db
      .prepare(
        `
        SELECT
          shop_name,
          receipt_footer,
          receipt_show_staff,
          receipt_show_payment,
          receipt_show_datetime
        FROM settings
        WHERE id = 1
        LIMIT 1
        `
      )
      .get() as
      | {
          shop_name: string;
          receipt_footer: string;
          receipt_show_staff: number;
          receipt_show_payment: number;
          receipt_show_datetime: number;
        }
      | undefined;

    const totalQuantity = items.reduce(
      (sum, item) => sum + Number(item.quantity || 0),
      0
    );

    return Response.json({
      success: true,
      sale: {
        ...sale,
        total: Number(sale.total || 0),
        total_quantity: totalQuantity,
        items: items.map((item) => ({
          ...item,
          quantity: Number(item.quantity || 0),
          unit_price: Number(item.unit_price || 0),
          line_total:
            Number(item.unit_price || 0) * Number(item.quantity || 0),
        })),
      },
      shop: {
        name: settings?.shop_name || "My Shop",
        receiptFooter: settings?.receipt_footer ?? "",
        showStaff: Number(settings?.receipt_show_staff ?? 1) === 1,
        showPayment: Number(settings?.receipt_show_payment ?? 1) === 1,
        showDatetime: Number(settings?.receipt_show_datetime ?? 1) === 1,
      },
      requestedBy: {
        id: user.user_id,
        name: user.name,
        role: user.role,
      },
    });
  } catch (error) {
    console.error("Receipt error:", error);

    return Response.json(
      {
        success: false,
        error: "Failed to load receipt.",
      },
      { status: 500 }
    );
  }
}