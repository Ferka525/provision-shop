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

export async function POST(request: NextRequest) {
  try {
    const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;

    // If there is no session, simply clear the cookie.
    if (!sessionToken) {
      const response = NextResponse.json({
        success: true,
      });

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

    const tokenHash = hashSessionToken(sessionToken);

    // Remove the current session from the database.
    db.prepare(`
      DELETE FROM sessions
      WHERE token_hash = ?
    `).run(tokenHash);

    // Remove the session cookie from the browser.
    const response = NextResponse.json({
      success: true,
    });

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
  } catch (error) {
    console.error("Logout error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to sign out.",
      },
      { status: 500 }
    );
  }
}