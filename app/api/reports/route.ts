import { cookies } from "next/headers";
import crypto from "crypto";
import db from "@/lib/db";

export const runtime = "nodejs";

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function getAuthenticatedUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get("shop_session")?.value;

  if (!token) return null;

  const tokenHash = hashToken(token);

  const session = db
    .prepare(
      `
      SELECT
        s.user_id,
        s.expires_at,
        u.name,
        u.role,
        u.active
      FROM sessions s
      INNER JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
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

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }

  if (!session.active) return null;

  return session;
}

const WEEK_START = `date(
  'now',
  'localtime',
  '-' || ((CAST(strftime('%w', 'now', 'localtime') AS INTEGER) + 6) % 7) || ' days'
)`;

export async function GET() {
  try {
    const user = await getAuthenticatedUser();

    if (!user) {
      return Response.json(
        { success: false, error: "Unauthorized." },
        { status: 401 }
      );
    }

    // Keep sales totals separate from sale_items so a sale with multiple
    // products is counted once rather than once per line item.
    const salesTotals = db
      .prepare(
        `
        SELECT
          COALESCE(SUM(total), 0) AS sales,
          COUNT(id) AS transactions
        FROM sales
        WHERE date(created_at, 'localtime') >= ${WEEK_START}
        `
      )
      .get() as { sales: number; transactions: number };

    const grossProfit = db
      .prepare(
        `
        SELECT COALESCE(
          SUM(si.quantity * (si.unit_price - si.buying_price)),
          0
        ) AS gross_profit
        FROM sale_items si
        INNER JOIN sales s ON s.id = si.sale_id
        WHERE date(s.created_at, 'localtime') >= ${WEEK_START}
        `
      )
      .get() as { gross_profit: number };

    const expenses = db
      .prepare(
        `
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM expenses
        WHERE date(created_at, 'localtime') >= ${WEEK_START}
        `
      )
      .get() as { total: number };

    const topProducts = db
      .prepare(
        `
        SELECT
          p.name,
          COALESCE(SUM(si.quantity), 0) AS units
        FROM sale_items si
        INNER JOIN sales s ON s.id = si.sale_id
        INNER JOIN products p ON p.id = si.product_id
        WHERE date(s.created_at, 'localtime') >= ${WEEK_START}
        GROUP BY p.id, p.name
        ORDER BY units DESC, p.name ASC
        LIMIT 10
        `
      )
      .all() as { name: string; units: number }[];

    const paymentBreakdown = db
      .prepare(
        `
        SELECT
          payment_method AS name,
          COALESCE(SUM(total), 0) AS total,
          COUNT(id) AS transactions
        FROM sales
        WHERE date(created_at, 'localtime') >= ${WEEK_START}
        GROUP BY payment_method
        ORDER BY total DESC
        `
      )
      .all() as {
        name: string;
        total: number;
        transactions: number;
      }[];

    const weeklySales = Number(salesTotals.sales || 0);
    const weeklyTransactions = Number(salesTotals.transactions || 0);
    const weeklyGrossProfit = Number(grossProfit.gross_profit || 0);
    const weeklyExpenses = Number(expenses.total || 0);

    return Response.json({
      success: true,
      period: "Current week",
      totals: {
        sales: weeklySales,
        grossProfit: weeklyGrossProfit,
        expenses: weeklyExpenses,
        estimatedNet: weeklyGrossProfit - weeklyExpenses,
        transactions: weeklyTransactions,
      },
      topProducts: topProducts.map((item) => ({
        name: item.name,
        units: Number(item.units || 0),
      })),
      paymentBreakdown: paymentBreakdown.map((item) => ({
        name: item.name,
        total: Number(item.total || 0),
        transactions: Number(item.transactions || 0),
      })),
    });
  } catch (error) {
    console.error("Failed to load reports:", error);

    return Response.json(
      { success: false, error: "Failed to load reports." },
      { status: 500 }
    );
  }
}
