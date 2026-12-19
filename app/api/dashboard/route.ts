import db from "@/lib/db";
import { getSessionUser } from "@/lib/action-verification";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Shop data is only for logged-in, active users.
    const user = await getSessionUser();

    if (!user) {
      return Response.json(
        { success: false, error: "Please sign in again to continue." },
        { status: 401 }
      );
    }

    /*
     * Today's sales
     */
    const todaySales = db
      .prepare(
        `
        SELECT
          COALESCE(SUM(total), 0) AS total,
          COUNT(*) AS transactions
        FROM sales
        WHERE date(created_at, 'localtime') = date('now', 'localtime')
        `
      )
      .get() as {
      total: number;
      transactions: number;
    };

    /*
     * Today's gross profit
     *
     * Selling price - buying price
     * multiplied by quantity.
     */
    const todayProfit = db
      .prepare(
        `
        SELECT
          COALESCE(
            SUM(
              (unit_price - buying_price) * quantity
            ),
            0
          ) AS profit
        FROM sale_items
        WHERE sale_id IN (
          SELECT id
          FROM sales
          WHERE date(created_at, 'localtime') =
                date('now', 'localtime')
        )
        `
      )
      .get() as {
      profit: number;
    };

    /*
     * Today's expenses
     */
    const todayExpenses = db
      .prepare(
        `
        SELECT
          COALESCE(SUM(amount), 0) AS total
        FROM expenses
        WHERE date(created_at, 'localtime') =
              date('now', 'localtime')
        `
      )
      .get() as {
      total: number;
    };

    /*
     * Low-stock threshold
     *
     * The owner can control the dashboard threshold from Settings.
     * Fall back to 5 if the setting is unavailable.
     */
    const settings = db
      .prepare(
        `
        SELECT low_stock_threshold
        FROM settings
        WHERE id = 1
        LIMIT 1
        `
      )
      .get() as { low_stock_threshold: number } | undefined;

    const lowStockThreshold =
      settings && Number.isInteger(Number(settings.low_stock_threshold))
        ? Number(settings.low_stock_threshold)
        : 5;

    /*
     * Products with low stock
     */
    const lowStock = db
      .prepare(
        `
        SELECT
          id,
          name,
          category,
          stock,
          low_stock_level
        FROM products
        WHERE stock <= ?
        ORDER BY stock ASC, name ASC
        `
      )
      .all(lowStockThreshold);

    /*
     * Recent transactions
     */
    const recentSales = db
      .prepare(
        `
        SELECT
          sales.id,
          sales.total,
          sales.payment_method,
          sales.created_at,
          COALESCE(users.name, 'Unknown') AS staff,
          COALESCE(
            SUM(sale_items.quantity),
            0
          ) AS item_count
        FROM sales

        LEFT JOIN users
          ON users.id = sales.user_id

        LEFT JOIN sale_items
          ON sale_items.sale_id = sales.id

        GROUP BY sales.id

        ORDER BY sales.created_at DESC

        LIMIT 10
        `
      )
      .all();

    /*
     * Hourly sales for today
     */
    const hourlySales = db
      .prepare(
        `
        SELECT
          strftime(
            '%H',
            created_at,
            'localtime'
          ) AS hour,

          COALESCE(SUM(total), 0) AS total

        FROM sales

        WHERE date(created_at, 'localtime') =
              date('now', 'localtime')

        GROUP BY hour

        ORDER BY hour ASC
        `
      )
      .all();

    return Response.json({
      success: true,

      today: {
        sales: Number(todaySales.total),
        transactions: Number(todaySales.transactions),
        profit: Number(todayProfit.profit),
        expenses: Number(todayExpenses.total),
        net: Number(todayProfit.profit) - Number(todayExpenses.total),
      },

      lowStock,
      lowStockThreshold,

      recentSales,

      hourlySales,
    });
  } catch (error) {
    console.error(
      "Failed to load dashboard:",
      error
    );

    return Response.json(
      {
        success: false,
        error: "Failed to load dashboard data.",
      },
      {
        status: 500,
      }
    );
  }
}