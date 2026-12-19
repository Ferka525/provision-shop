import { cookies } from "next/headers";
import crypto from "crypto";
import db from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("shop_session")?.value;

    if (!token) {
      return Response.json(
        { success: false, error: "Authentication required." },
        { status: 401 }
      );
    }

    const tokenHash = hashSessionToken(token);

    const session = db
      .prepare(`
        SELECT
          sessions.user_id,
          sessions.expires_at,
          users.active
        FROM sessions
        INNER JOIN users
          ON users.id = sessions.user_id
        WHERE sessions.token_hash = ?
        LIMIT 1
      `)
      .get(tokenHash) as
      | {
          user_id: number;
          expires_at: string;
          active: number;
        }
      | undefined;

    if (!session) {
      return Response.json(
        { success: false, error: "Invalid or expired session." },
        { status: 401 }
      );
    }

    const expirationTime = new Date(session.expires_at).getTime();

    if (Number.isNaN(expirationTime) || expirationTime <= Date.now()) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);

      return Response.json(
        { success: false, error: "Session expired." },
        { status: 401 }
      );
    }

    if (Number(session.active) !== 1) {
      return Response.json(
        { success: false, error: "This account is inactive." },
        { status: 403 }
      );
    }

    const sales = db
      .prepare(`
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
          COALESCE(users.name, 'Unknown') AS staff,
          COUNT(sale_items.id) AS item_count
        FROM sales
        LEFT JOIN users
          ON users.id = sales.user_id
        LEFT JOIN sale_items
          ON sale_items.sale_id = sales.id
        GROUP BY
          sales.id,
          sales.payment_method,
          sales.total,
          sales.created_at,
          users.name
        ORDER BY datetime(sales.created_at) DESC, sales.id DESC
        LIMIT 100
      `)
      .all() as Array<{
        id: number;
        daily_sale_number: number;
        payment_method: string;
        total: number;
        created_at: string;
        staff: string;
        item_count: number;
      }>;

    const items = db
      .prepare(`
        SELECT
          sale_items.sale_id,
          sale_items.product_id,
          sale_items.quantity,
          sale_items.unit_price,
          sale_items.buying_price,
          products.name AS product_name
        FROM sale_items
        INNER JOIN products
          ON products.id = sale_items.product_id
        WHERE sale_items.sale_id IN (
          SELECT id
          FROM sales
          ORDER BY datetime(created_at) DESC, id DESC
          LIMIT 100
        )
        ORDER BY sale_items.sale_id DESC, sale_items.id ASC
      `)
      .all() as Array<{
        sale_id: number;
        product_id: number;
        quantity: number;
        unit_price: number;
        buying_price: number;
        product_name: string;
      }>;

    const itemsBySale = new Map<number, typeof items>();

    for (const item of items) {
      const current = itemsBySale.get(item.sale_id) || [];
      current.push(item);
      itemsBySale.set(item.sale_id, current);
    }

    return Response.json({
      success: true,
      sales: sales.map((sale) => ({
        ...sale,
        item_count: Number(sale.item_count || 0),
        total: Number(sale.total || 0),
        items: itemsBySale.get(sale.id) || [],
      })),
    });
  } catch (error) {
    console.error("Sales history error:", error);

    return Response.json(
      {
        success: false,
        error:
          "Failed to load sales history.",
      },
      { status: 500 }
    );
  }
}
