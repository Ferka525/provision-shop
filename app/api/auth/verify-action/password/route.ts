import { NextResponse } from "next/server";
import {
  getSessionUser,
  isOwner,
  isActionPurpose,
  verifyUserPassword,
  issueActionPass,
  setActionPassCookie,
} from "@/lib/action-verification";
import { lockMessage, lockRemaining, recordFailure, recordSuccess } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/auth/verify-action/password
// Body: { password: string, purpose: "clear_logs" }
//
// Checks the OWNER'S password on the server against the logged-in
// session (not a username sent by the browser). On success, issues a
// one-time pass cookie for that purpose. Does not create a new login
// session.
export async function POST(request: Request) {
  try {
    const user = await getSessionUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Please sign in again to continue." },
        { status: 401 }
      );
    }

    if (!isOwner(user)) {
      return NextResponse.json(
        { success: false, error: "Only the owner can do this." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const password = typeof body.password === "string" ? body.password : "";
    const purpose = body.purpose;

    if (!isActionPurpose(purpose)) {
      return NextResponse.json(
        { success: false, error: "Invalid verification request." },
        { status: 400 }
      );
    }

    if (!password) {
      return NextResponse.json(
        { success: false, error: "Enter the owner password to continue." },
        { status: 400 }
      );
    }

    const limitKey = `owner-check:${user.id}`;
    const wait = lockRemaining(limitKey);

    if (wait > 0) {
      return NextResponse.json(
        { success: false, error: lockMessage(wait) },
        { status: 429 }
      );
    }

    if (!verifyUserPassword(user.id, password)) {
      recordFailure(limitKey, 5);

      // Small delay to slow down repeated guessing.
      await new Promise((resolve) => setTimeout(resolve, 800));

      return NextResponse.json(
        { success: false, error: "Incorrect owner password." },
        { status: 401 }
      );
    }

    recordSuccess(limitKey);

    const token = issueActionPass(user.id, purpose, "password");

    const response = NextResponse.json({
      success: true,
      message: "Owner verified.",
    });

    setActionPassCookie(response, token);

    return response;
  } catch (error) {
    console.error("Owner password verification error:", error);

    return NextResponse.json(
      { success: false, error: "Verification failed. Please try again." },
      { status: 500 }
    );
  }
}