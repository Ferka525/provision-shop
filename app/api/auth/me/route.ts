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

export async function GET(request: NextRequest) {
  try {
    const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;

    if (!sessionToken) {
      return NextResponse.json(
        {
          success: false,
          user: null,
        },
        { status: 401 }
      );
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
      return NextResponse.json(
        {
          success: false,
          user: null,
        },
        { status: 401 }
      );
    }

    // Check whether the session has expired.
    const expirationTime = new Date(
      session.expires_at
    ).getTime();

    // Expired, or the account was deactivated: sign this device out.
    if (
      Number.isNaN(expirationTime) ||
      expirationTime <= Date.now() ||
      Number(session.active) !== 1
    ) {
      db.prepare(`
        DELETE FROM sessions
        WHERE token_hash = ?
      `).run(tokenHash);

      const response = NextResponse.json(
        {
          success: false,
          user: null,
        },
        { status: 401 }
      );

      response.cookies.set({
        name: SESSION_COOKIE,
        value: "",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });

      return response;
    }

    // The shop name (from Settings) is shown in the menu for everyone.
    const settings = db
      .prepare(`SELECT shop_name FROM settings WHERE id = 1 LIMIT 1`)
      .get() as { shop_name: string } | undefined;

    return NextResponse.json({
      success: true,
      user: {
        id: session.id,
        name: session.name,
        role: session.role,
        username: session.username,
      },
      shopName: settings?.shop_name || "My Shop",
    });
  } catch (error) {
    console.error("Authentication check error:", error);

    return NextResponse.json(
      {
        success: false,
        user: null,
      },
      { status: 500 }
    );
  }
}