import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import db from "@/lib/db";
import {
  clientIp,
  lockMessage,
  lockRemaining,
  recordFailure,
  recordSuccess,
} from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SESSION_COOKIE = "shop_session";
const SESSION_DAYS = 7;

// Used when the username does not exist, so a wrong username takes as
// long to check as a wrong password (nobody can discover real usernames
// by timing the response).
const DUMMY_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;

function passwordMatches(password: string, storedHash: string): boolean {
  try {
    const [salt, originalHash] = storedHash.split(":");

    if (!salt || !originalHash) {
      return false;
    }

    const originalBuffer = Buffer.from(originalHash, "hex");
    const derivedBuffer = crypto.scryptSync(password, salt, 64);

    if (originalBuffer.length !== derivedBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(originalBuffer, derivedBuffer);
  } catch {
    return false;
  }
}

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// The login screen reads `error`; older code read `message`. Send both.
function fail(text: string, status: number) {
  return NextResponse.json(
    { success: false, error: text, message: text },
    { status }
  );
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));

    const username =
      typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!username || !password) {
      return fail("Username and password are required.", 400);
    }

    if (username.length > 50 || password.length > 128) {
      return fail("Invalid username or password.", 401);
    }

    // Too many recent failures for this username or this device?
    const userKey = `login-user:${username}`;
    const ipKey = `login-ip:${clientIp(request)}`;
    const wait = Math.max(lockRemaining(userKey), lockRemaining(ipKey));

    if (wait > 0) {
      return fail(lockMessage(wait), 429);
    }

    const user = db
      .prepare(`
        SELECT
          id,
          name,
          role,
          username,
          password_hash,
          active
        FROM users
        WHERE LOWER(username) = ?
        LIMIT 1
      `)
      .get(username) as
      | {
          id: number;
          name: string;
          role: string;
          username: string;
          password_hash: string | null;
          active: number;
        }
      | undefined;

    const passwordIsValid = passwordMatches(
      password,
      user?.password_hash || DUMMY_HASH
    );

    if (!user || !user.password_hash || !passwordIsValid) {
      recordFailure(userKey, 5);
      recordFailure(ipKey, 20);
      return fail("Invalid username or password.", 401);
    }

    recordSuccess(userKey);

    // Block deactivated accounts from creating new sessions.
    if (Number(user.active) !== 1) {
      return fail(
        "This account has been deactivated. Please contact the owner.",
        403
      );
    }

    // Remove expired sessions (expires_at is stored as an ISO date).
    db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).run(
      new Date().toISOString()
    );

    const sessionToken = crypto.randomBytes(32).toString("hex");

    const expiresAt = new Date(
      Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    db.prepare(`
      INSERT INTO sessions (
        token_hash,
        user_id,
        expires_at
      )
      VALUES (?, ?, ?)
    `).run(hashSessionToken(sessionToken), user.id, expiresAt);

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        username: user.username,
      },
    });

    response.cookies.set({
      name: SESSION_COOKIE,
      value: sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_DAYS * 24 * 60 * 60,
    });

    return response;
  } catch (error) {
    console.error("Login error:", error);
    return fail("Something went wrong while signing in.", 500);
  }
}
