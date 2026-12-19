import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  ACTION_PASS_COOKIE,
  getSessionUser,
  isOwner,
  consumeActionPass,
  clearActionPassCookie,
} from "@/lib/action-verification";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LOG_TYPES = ["sales", "expenses", "stock", "all"] as const;
type LogType = (typeof LOG_TYPES)[number];

// Thrown when the one-time pass is missing, used, expired, or not ours.
class VerificationRequired extends Error {}

// POST /api/logs/clear
// Body: { type: "sales" | "expenses" | "stock" | "all" }
//
// Requires ALL of:
//   1. a valid, active login session
//   2. the owner role
//   3. a one-time "clear_logs" pass from
//      /api/auth/verify-action/password or /api/auth/verify-action/passkey
//
// The pass is used up in the same transaction as the delete, so it
// cannot be reused, and it is not used up if the delete fails.
export async function POST(request: NextRequest) {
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
        { success: false, error: "Owner authorization required." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const type = String(body.type || "") as LogType;

    if (!LOG_TYPES.includes(type)) {
      return NextResponse.json(
        { success: false, error: "Invalid log type." },
        { status: 400 }
      );
    }

    const passToken = request.cookies.get(ACTION_PASS_COOKIE)?.value;

    const clear = db.transaction(() => {
      if (!consumeActionPass(passToken, user.id, "clear_logs")) {
        throw new VerificationRequired();
      }

      if (type === "sales" || type === "all") {
        db.prepare("DELETE FROM sale_items WHERE sale_id IN (SELECT id FROM sales)").run();
        db.prepare("DELETE FROM sales").run();
      }

      if (type === "expenses" || type === "all") {
        db.prepare("DELETE FROM expenses").run();
      }

      if (type === "stock" || type === "all") {
        db.prepare("DELETE FROM stock_movements").run();
      }
    });

    try {
      clear();
    } catch (error) {
      if (error instanceof VerificationRequired) {
        const response = NextResponse.json(
          {
            success: false,
            error: "Owner verification required. Please verify again.",
          },
          { status: 403 }
        );
        clearActionPassCookie(response);
        return response;
      }
      throw error;
    }

    const response = NextResponse.json({
      success: true,
      message: "Selected history was cleared.",
    });

    clearActionPassCookie(response);

    return response;
  } catch (error) {
    console.error("Clear logs error:", error);

    return NextResponse.json(
      { success: false, error: "Failed to clear logs." },
      { status: 500 }
    );
  }
}