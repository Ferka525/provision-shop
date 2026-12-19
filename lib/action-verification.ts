import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import crypto from "crypto";
import db from "@/lib/db";

// ============================================================
// One-time passes for sensitive owner actions (e.g. Clear Logs)
//
// Flow:
// 1. Owner proves who they are on the SERVER (password or Face ID).
// 2. Server issues a random pass, stores only its hash, and puts the
//    raw pass in an HTTP-only cookie.
// 3. The protected route consumes the pass. It only works once, only
//    for the same user, only for the same purpose, and only for a
//    few minutes.
// ============================================================

export const ACTION_PASS_COOKIE = "shop_action_pass";
export const ACTION_PASS_MINUTES = 5;
export const ACTION_PURPOSES = ["clear_logs"] as const;

export type ActionPurpose = (typeof ACTION_PURPOSES)[number];
export type ActionMethod = "password" | "passkey";

export function isActionPurpose(value: unknown): value is ActionPurpose {
  return ACTION_PURPOSES.includes(value as ActionPurpose);
}

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

// ------------------------------------------------------------
// Session
// ------------------------------------------------------------

export type SessionUser = {
  id: number;
  name: string;
  username: string;
  role: string;
};

// Find the logged-in, active user from the shop_session cookie.
export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get("shop_session")?.value;

  if (!token) return null;

  const session = db
    .prepare(`
      SELECT
        users.id,
        users.name,
        users.username,
        users.role,
        users.active,
        sessions.expires_at
      FROM sessions
      INNER JOIN users
        ON users.id = sessions.user_id
      WHERE sessions.token_hash = ?
      LIMIT 1
    `)
    .get(sha256(token)) as
    | {
        id: number;
        name: string;
        username: string;
        role: string;
        active: number;
        expires_at: string;
      }
    | undefined;

  if (!session) return null;

  const expirationTime = new Date(session.expires_at).getTime();

  if (Number.isNaN(expirationTime) || expirationTime <= Date.now()) {
    return null;
  }

  if (Number(session.active) !== 1) return null;

  return {
    id: session.id,
    name: session.name,
    username: session.username,
    role: session.role,
  };
}

export function isOwner(user: SessionUser | null): user is SessionUser {
  return !!user && String(user.role).toLowerCase() === "owner";
}

// ------------------------------------------------------------
// Password check (same format as login: "salt:hash", scrypt 64)
// ------------------------------------------------------------

export function verifyUserPassword(userId: number, password: string): boolean {
  const row = db
    .prepare(`SELECT password_hash FROM users WHERE id = ? LIMIT 1`)
    .get(userId) as { password_hash: string | null } | undefined;

  if (!row?.password_hash || !password) return false;

  try {
    const [salt, storedHash] = row.password_hash.split(":");
    if (!salt || !storedHash) return false;

    const storedBuffer = Buffer.from(storedHash, "hex");
    const derivedBuffer = crypto.scryptSync(password, salt, storedBuffer.length);

    return (
      storedBuffer.length === derivedBuffer.length &&
      crypto.timingSafeEqual(storedBuffer, derivedBuffer)
    );
  } catch {
    return false;
  }
}

// ------------------------------------------------------------
// Issue a pass
// ------------------------------------------------------------

export function issueActionPass(
  userId: number,
  purpose: ActionPurpose,
  method: ActionMethod
): string {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ACTION_PASS_MINUTES * 60 * 1000);
  const token = crypto.randomBytes(32).toString("hex");

  db.transaction(() => {
    // Tidy up: remove passes that are used or expired.
    db.prepare(`
      DELETE FROM action_verifications
      WHERE used_at IS NOT NULL OR expires_at <= ?
    `).run(now.toISOString());

    // Only one live pass per user and purpose.
    db.prepare(`
      DELETE FROM action_verifications
      WHERE user_id = ? AND purpose = ?
    `).run(userId, purpose);

    db.prepare(`
      INSERT INTO action_verifications (
        token_hash,
        user_id,
        purpose,
        method,
        expires_at
      )
      VALUES (?, ?, ?, ?, ?)
    `).run(sha256(token), userId, purpose, method, expiresAt.toISOString());
  })();

  return token;
}

export function setActionPassCookie(response: NextResponse, token: string) {
  response.cookies.set({
    name: ACTION_PASS_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/logs",
    maxAge: ACTION_PASS_MINUTES * 60,
  });
}

export function clearActionPassCookie(response: NextResponse) {
  response.cookies.set({
    name: ACTION_PASS_COOKIE,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/logs",
    maxAge: 0,
  });
}

// ------------------------------------------------------------
// Consume a pass (used by the protected route)
// Returns true only once per pass.
// ------------------------------------------------------------

export function consumeActionPass(
  token: string | undefined,
  userId: number,
  purpose: ActionPurpose
): boolean {
  if (!token) return false;

  const result = db
    .prepare(`
      UPDATE action_verifications
      SET used_at = ?
      WHERE token_hash = ?
        AND user_id = ?
        AND purpose = ?
        AND used_at IS NULL
        AND expires_at > ?
    `)
    .run(
      new Date().toISOString(),
      sha256(token),
      userId,
      purpose,
      new Date().toISOString()
    );

  return result.changes === 1;
}
