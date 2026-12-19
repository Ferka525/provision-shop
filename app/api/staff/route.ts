import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import db from "@/lib/db";

export const dynamic = "force-dynamic";

const SESSION_COOKIE = "shop_session";

type OwnerSession = {
  userId: number;
  name: string;
  role: string;
  username: string;
};

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function getOwnerSession(
  request: NextRequest
): OwnerSession | { error: string; status: number } {
  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;

  if (!sessionToken) {
    return { error: "Authentication required.", status: 401 };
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
    return { error: "Invalid or expired session.", status: 401 };
  }

  const expirationTime = new Date(session.expires_at).getTime();

  if (Number.isNaN(expirationTime) || expirationTime <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return { error: "Session expired.", status: 401 };
  }

  if (Number(session.active) !== 1) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return { error: "This account has been deactivated.", status: 403 };
  }

  if (session.role.toLowerCase() !== "owner") {
    return { error: "Owner access required.", status: 403 };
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
    const session = getOwnerSession(request);

    if ("error" in session) {
      return NextResponse.json(
        { success: false, error: session.error },
        { status: session.status }
      );
    }

    const activities = db
      .prepare(`
        SELECT *
        FROM (
          SELECT
            sales.id AS id,
            'SALE' AS type,
            COALESCE(users.name, 'Unknown') AS person,
            'completed a sale' AS action,
            printf(
              'Sale S-%d · GH₵%.2f · %s',
              sales.id,
              sales.total,
              sales.payment_method
            ) AS detail,
            sales.created_at AS created_at
          FROM sales
          LEFT JOIN users
            ON users.id = sales.user_id

          UNION ALL

          SELECT
            stock_movements.id AS id,
            stock_movements.type AS type,
            COALESCE(users.name, 'Unknown') AS person,
            CASE
              WHEN stock_movements.type = 'RECEIVED'
                THEN 'received stock'
              WHEN stock_movements.type = 'INITIAL_STOCK'
                THEN 'added initial stock'
              WHEN stock_movements.type = 'SALE'
                THEN 'recorded a stock deduction'
              ELSE 'changed stock'
            END AS action,
            printf(
              '%s · %s units',
              products.name,
              ABS(stock_movements.quantity)
            ) AS detail,
            stock_movements.created_at AS created_at
          FROM stock_movements
          LEFT JOIN products
            ON products.id = stock_movements.product_id
          LEFT JOIN users
            ON users.id = stock_movements.user_id
        )
        ORDER BY datetime(created_at) DESC
        LIMIT 50
      `)
      .all();

    const users = db
      .prepare(`
        SELECT
          id,
          name,
          role,
          username,
          active,
          created_at
        FROM users
        ORDER BY
          CASE WHEN LOWER(role) = 'owner' THEN 0 ELSE 1 END,
          datetime(created_at) ASC,
          id ASC
      `)
      .all();

    return NextResponse.json({
      success: true,
      activities,
      users,
    });
  } catch (error) {
    console.error("Staff GET error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          "Failed to load staff information.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = getOwnerSession(request);

    if ("error" in session) {
      return NextResponse.json(
        { success: false, error: session.error },
        { status: session.status }
      );
    }

    const body = await request.json();

    const name =
      typeof body.name === "string" ? body.name.trim() : "";

    const username =
      typeof body.username === "string"
        ? body.username.trim().toLowerCase()
        : "";

    const password =
      typeof body.password === "string" ? body.password : "";

    const role =
      typeof body.role === "string"
        ? body.role.trim().toLowerCase()
        : "staff";

    if (!name) {
      return NextResponse.json(
        { success: false, error: "Employee name is required." },
        { status: 400 }
      );
    }

    if (!username) {
      return NextResponse.json(
        { success: false, error: "Username is required." },
        { status: 400 }
      );
    }

    if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Username must be 3-30 characters and may contain lowercase letters, numbers, dots, underscores or hyphens.",
        },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        {
          success: false,
          error: "Password must be at least 6 characters.",
        },
        { status: 400 }
      );
    }

    if (role !== "staff" && role !== "owner") {
      return NextResponse.json(
        {
          success: false,
          error: "Role must be Staff or Owner.",
        },
        { status: 400 }
      );
    }

    const existingUser = db
      .prepare(`
        SELECT id
        FROM users
        WHERE LOWER(username) = LOWER(?)
        LIMIT 1
      `)
      .get(username) as { id: number } | undefined;

    if (existingUser) {
      return NextResponse.json(
        { success: false, error: "That username is already in use." },
        { status: 409 }
      );
    }

    const result = db
      .prepare(`
        INSERT INTO users (
          name,
          role,
          username,
          password_hash,
          active
        )
        VALUES (?, ?, ?, ?, 1)
      `)
      .run(name, role, username, hashPassword(password));

    const createdUser = db
      .prepare(`
        SELECT
          id,
          name,
          role,
          username,
          active,
          created_at
        FROM users
        WHERE id = ?
        LIMIT 1
      `)
      .get(Number(result.lastInsertRowid));

    return NextResponse.json(
      {
        success: true,
        message: `${name} has been added successfully.`,
        user: createdUser,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Create staff error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          "Failed to create employee.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = getOwnerSession(request);

    if ("error" in session) {
      return NextResponse.json(
        { success: false, error: session.error },
        { status: session.status }
      );
    }

    const body = await request.json();
    const userId = Number(body.userId);

    if (!Number.isInteger(userId) || userId <= 0) {
      return NextResponse.json(
        { success: false, error: "A valid employee ID is required." },
        { status: 400 }
      );
    }

    const action =
      typeof body.action === "string"
        ? body.action.trim().toLowerCase()
        : "";

    if (
      action !== "deactivate" &&
      action !== "activate" &&
      action !== "reset-password"
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid staff account action." },
        { status: 400 }
      );
    }

    if (userId === session.userId) {
      return NextResponse.json(
        {
          success: false,
          error: "You cannot change your own account here. Use Settings instead.",
        },
        { status: 400 }
      );
    }

    const targetUser = db
      .prepare(`
        SELECT
          id,
          name,
          role,
          username,
          active
        FROM users
        WHERE id = ?
        LIMIT 1
      `)
      .get(userId) as
      | {
          id: number;
          name: string;
          role: string;
          username: string;
          active: number;
        }
      | undefined;

    if (!targetUser) {
      return NextResponse.json(
        { success: false, error: "Employee account not found." },
        { status: 404 }
      );
    }

    if (targetUser.role.toLowerCase() === "owner") {
      return NextResponse.json(
        {
          success: false,
          error:
            "Owner accounts cannot be changed from Staff Management.",
        },
        { status: 403 }
      );
    }

    // Owner sets a new password for a worker who forgot theirs.
    if (action === "reset-password") {
      const newPassword =
        typeof body.newPassword === "string" ? body.newPassword : "";

      if (newPassword.length < 6 || newPassword.length > 128) {
        return NextResponse.json(
          {
            success: false,
            error: "The new password must be between 6 and 128 characters.",
          },
          { status: 400 }
        );
      }

      db.transaction(() => {
        db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(
          hashPassword(newPassword),
          userId
        );

        // Sign the worker out everywhere; they log in with the new password.
        db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(userId);
      })();

      return NextResponse.json({
        success: true,
        message: `${targetUser.name}'s password has been reset. Give them the new password.`,
        user: targetUser,
      });
    }

    const newActiveValue = action === "activate" ? 1 : 0;

    db.prepare(`
      UPDATE users
      SET active = ?
      WHERE id = ?
    `).run(newActiveValue, userId);

    if (newActiveValue === 0) {
      db.prepare(`
        DELETE FROM sessions
        WHERE user_id = ?
      `).run(userId);
    }

    return NextResponse.json({
      success: true,
      message:
        action === "activate"
          ? `${targetUser.name} has been reactivated.`
          : `${targetUser.name} has been deactivated.`,
      user: {
        ...targetUser,
        active: newActiveValue,
      },
    });
  } catch (error) {
    console.error("Staff status update error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          "Failed to update employee account.",
      },
      { status: 500 }
    );
  }
}
