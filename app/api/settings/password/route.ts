import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import crypto from "crypto";
import db from "@/lib/db";
import { getSessionUser, verifyUserPassword } from "@/lib/action-verification";
import { lockMessage, lockRemaining, recordFailure, recordSuccess } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/settings/password
// Body: { currentPassword, newPassword, confirmPassword }
//
// Changes the password of the LOGGED-IN user only. The user is taken
// from the shop_session cookie, never from the request body.
// After a successful change, every other session for this account is
// signed out, so an old or stolen login stops working. The current
// device stays signed in.

const MIN_LENGTH = 6;
const MAX_LENGTH = 128;

// Same format as lib/db.ts and the login route: "salt:hash" (scrypt, 64 bytes)
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function fail(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status });
}

export async function POST(request: Request) {
  try {
    const user = await getSessionUser();

    if (!user) {
      return fail("Please sign in again to continue.", 401);
    }

    const body = await request.json().catch(() => ({}));

    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword : "";
    const confirmPassword =
      typeof body.confirmPassword === "string" ? body.confirmPassword : "";

    if (!currentPassword || !newPassword || !confirmPassword) {
      return fail("Complete all password fields.", 400);
    }

    if (newPassword.length < MIN_LENGTH) {
      return fail(`New password must be at least ${MIN_LENGTH} characters.`, 400);
    }

    if (newPassword.length > MAX_LENGTH) {
      return fail(`New password must be at most ${MAX_LENGTH} characters.`, 400);
    }

    if (newPassword !== confirmPassword) {
      return fail("The new passwords do not match.", 400);
    }

    if (newPassword === currentPassword) {
      return fail("New password must be different from your current password.", 400);
    }

    const limitKey = `password-change:${user.id}`;
    const wait = lockRemaining(limitKey);

    if (wait > 0) {
      return fail(lockMessage(wait), 429);
    }

    if (!verifyUserPassword(user.id, currentPassword)) {
      recordFailure(limitKey, 5);
      // Small delay to slow down repeated guessing.
      await new Promise((resolve) => setTimeout(resolve, 800));
      return fail("Your current password is incorrect.", 401);
    }

    recordSuccess(limitKey);

    const cookieStore = await cookies();
    const currentToken = cookieStore.get("shop_session")?.value ?? "";
    const currentTokenHash = currentToken ? sha256(currentToken) : "";

    db.transaction(() => {
      db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(
        hashPassword(newPassword),
        user.id
      );

      // Sign out every other device for this account.
      db.prepare(`
        DELETE FROM sessions
        WHERE user_id = ? AND token_hash <> ?
      `).run(user.id, currentTokenHash);

      // Any pending owner verification pass is no longer valid.
      db.prepare(`DELETE FROM action_verifications WHERE user_id = ?`).run(
        user.id
      );
    })();

    return NextResponse.json({
      success: true,
      message:
        "Password changed. Any other devices signed in to this account have been signed out.",
    });
  } catch (error) {
    console.error("Change password error:", error);
    return fail("Unable to change password. Please try again.", 500);
  }
}
