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

    const products = db
      .prepare(
        `
        SELECT
          p.id,
          p.name,
          p.category,
          p.buying_price,
          p.selling_price,
          p.stock,
          COALESCE(s.low_stock_threshold, 5) AS low_stock_level
        FROM products p
        LEFT JOIN settings s ON s.id = 1
        ORDER BY p.name ASC
        `
      )
      .all();

    return Response.json({
      success: true,
      products,
    });
  } catch (error) {
    console.error("Failed to load products:", error);

    return Response.json(
      {
        success: false,
        error: "Failed to load products",
      },
      {
        status: 500,
      }
    );
  }
}
