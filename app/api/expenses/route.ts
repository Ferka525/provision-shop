import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import db from "@/lib/db";

export const dynamic = "force-dynamic";

const SESSION_COOKIE = "shop_session";

function hashSessionToken(token: string): string {
  return crypto
    .createHash("sha256")
    .update(token)
    .digest("hex");
}

function getAuthenticatedUser(request: NextRequest) {
  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;

  if (!sessionToken) {
    return null;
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
    return null;
  }

  const expirationTime = new Date(session.expires_at).getTime();

  if (
    Number.isNaN(expirationTime) ||
    expirationTime <= Date.now()
  ) {
    db.prepare(`
      DELETE FROM sessions
      WHERE token_hash = ?
    `).run(tokenHash);

    return null;
  }

  if (Number(session.active) !== 1) {
    db.prepare(`
      DELETE FROM sessions
      WHERE token_hash = ?
    `).run(tokenHash);

    return null;
  }

  return session;
}

export async function GET(request: NextRequest) {
  try {
    const user = getAuthenticatedUser(request);

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "Authentication required.",
        },
        { status: 401 }
      );
    }

    const expenses = db
      .prepare(`
        SELECT
          expenses.id,
          expenses.category,
          expenses.amount,
          expenses.description,
          expenses.user_id,
          expenses.created_at,
          COALESCE(users.name, 'Unknown') AS user_name,
          COALESCE(users.name, 'Unknown') AS staff
        FROM expenses
        LEFT JOIN users
          ON users.id = expenses.user_id
        ORDER BY datetime(expenses.created_at) DESC
        LIMIT 100
      `)
      .all();

    return NextResponse.json({
      success: true,
      expenses,
    });
  } catch (error) {
    console.error("Load expenses error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          "Failed to load expenses.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = getAuthenticatedUser(request);

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "Authentication required.",
        },
        { status: 401 }
      );
    }

    const body = await request.json();

    const category = String(body.category ?? "").trim();
    const amount = Number(body.amount);
    const description = String(body.description ?? "").trim();

    if (!category) {
      return NextResponse.json(
        {
          success: false,
          error: "Expense category is required.",
        },
        { status: 400 }
      );
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Enter a valid expense amount.",
        },
        { status: 400 }
      );
    }

    if (amount > 1_000_000) {
      return NextResponse.json(
        {
          success: false,
          error: "Expense amount cannot be more than GH₵1,000,000.",
        },
        { status: 400 }
      );
    }

    if (!/^[\p{L}\p{N} &/.,'()-]+$/u.test(category)) {
      return NextResponse.json(
        {
          success: false,
          error: "Expense category contains characters that are not allowed.",
        },
        { status: 400 }
      );
    }

    if (category.length > 100) {
      return NextResponse.json(
        {
          success: false,
          error: "Expense category is too long.",
        },
        { status: 400 }
      );
    }

    if (description.length > 500) {
      return NextResponse.json(
        {
          success: false,
          error: "Expense description is too long.",
        },
        { status: 400 }
      );
    }

    const result = db
      .prepare(`
        INSERT INTO expenses (
          category,
          amount,
          description,
          user_id
        )
        VALUES (?, ?, ?, ?)
      `)
      .run(
        category,
        Math.round(amount * 100) / 100,
        description || null,
        user.id
      );

    const expense = db
      .prepare(`
        SELECT
          expenses.id,
          expenses.category,
          expenses.amount,
          expenses.description,
          expenses.user_id,
          expenses.created_at,
          COALESCE(users.name, 'Unknown') AS user_name,
          COALESCE(users.name, 'Unknown') AS staff
        FROM expenses
        LEFT JOIN users
          ON users.id = expenses.user_id
        WHERE expenses.id = ?
        LIMIT 1
      `)
      .get(Number(result.lastInsertRowid));

    return NextResponse.json({
      success: true,
      message: "Expense recorded successfully.",
      expense,
    });
  } catch (error) {
    console.error("Record expense error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          "Failed to record expense.",
      },
      { status: 500 }
    );
  }
}