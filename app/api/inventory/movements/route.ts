import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import db from "@/lib/db";

export const dynamic = "force-dynamic";

const SESSION_COOKIE = "shop_session";

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function getAuthenticatedUser(request: NextRequest) {
  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;

  if (!sessionToken) {
    return {
      error: "Authentication required.",
      status: 401,
    };
  }

  const tokenHash = hashSessionToken(sessionToken);

  const session = db
    .prepare(`
      SELECT
        sessions.user_id,
        sessions.expires_at,
        users.id,
        users.name,
        users.role,
        users.username,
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
        id: number;
        name: string;
        role: string;
        username: string;
        active: number;
      }
    | undefined;

  if (!session) {
    return {
      error: "Invalid or expired session.",
      status: 401,
    };
  }

  const expirationTime = new Date(session.expires_at).getTime();

  if (Number.isNaN(expirationTime) || expirationTime <= Date.now()) {
    db.prepare(`
      DELETE FROM sessions
      WHERE token_hash = ?
    `).run(tokenHash);

    return {
      error: "Session expired.",
      status: 401,
    };
  }

  if (Number(session.active) !== 1) {
    db.prepare(`
      DELETE FROM sessions
      WHERE token_hash = ?
    `).run(tokenHash);

    return {
      error: "This account has been deactivated.",
      status: 403,
    };
  }

  return {
    userId: session.user_id,
    name: session.name,
    role: session.role,
    username: session.username,
  };
}

export async function GET(request: NextRequest) {
  try {
    const auth = getAuthenticatedUser(request);

    if ("error" in auth) {
      return NextResponse.json(
        {
          success: false,
          error: auth.error,
        },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);

    const requestedLimit = Number(searchParams.get("limit") ?? "100");
    const limit = Math.min(
      Math.max(Number.isFinite(requestedLimit) ? Math.floor(requestedLimit) : 100, 1),
      500
    );

    const search = (searchParams.get("search") ?? "").trim();
    const type = (searchParams.get("type") ?? "ALL").trim().toUpperCase();

    const allowedTypes = new Set([
      "ALL",
      "INITIAL_STOCK",
      "RECEIVED",
      "SALE",
      "ADJUSTMENT_IN",
      "ADJUSTMENT_OUT",
    ]);

    if (!allowedTypes.has(type)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid stock movement type.",
        },
        { status: 400 }
      );
    }

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (type !== "ALL") {
      conditions.push("sm.type = ?");
      params.push(type);
    }

    if (search) {
      conditions.push(`
        (
          LOWER(COALESCE(p.name, '')) LIKE LOWER(?)
          OR LOWER(COALESCE(p.category, '')) LIKE LOWER(?)
          OR LOWER(COALESCE(u.name, '')) LIKE LOWER(?)
          OR LOWER(COALESCE(sm.note, '')) LIKE LOWER(?)
          OR CAST(COALESCE(sm.reference_id, '') AS TEXT) LIKE ?
        )
      `);

      const term = `%${search}%`;
      params.push(term, term, term, term, term);
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const movements = db
      .prepare(`
        SELECT
          sm.id,
          sm.product_id,
          sm.user_id,
          sm.type,
          sm.quantity,
          sm.reference_id,
          sm.note,
          sm.created_at,
          COALESCE(p.name, 'Unknown product') AS product_name,
          COALESCE(p.category, 'Other') AS product_category,
          COALESCE(u.name, 'Unknown') AS staff_name,
          COALESCE(u.role, '') AS staff_role,

          CASE
            WHEN sm.type = 'SALE' THEN -ABS(sm.quantity)
            WHEN sm.type = 'ADJUSTMENT_OUT' THEN -ABS(sm.quantity)
            ELSE ABS(sm.quantity)
          END AS signed_quantity

        FROM stock_movements sm

        LEFT JOIN products p
          ON p.id = sm.product_id

        LEFT JOIN users u
          ON u.id = sm.user_id

        ${whereClause}

        ORDER BY datetime(sm.created_at) DESC, sm.id DESC

        LIMIT ?
      `)
      .all(...params, limit);

    return NextResponse.json({
      success: true,
      movements,
    });
  } catch (error) {
    console.error("Inventory movements GET error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          "Failed to load stock movements.",
      },
      { status: 500 }
    );
  }
}
