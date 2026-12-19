import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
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
  let temporaryBackupPath = "";

  try {
    const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;

    if (!sessionToken) {
      return NextResponse.json(
        {
          success: false,
          error: "Authentication required.",
        },
        { status: 401 }
      );
    }

    const tokenHash = hashSessionToken(sessionToken);

    const session = db
      .prepare(`
        SELECT
          sessions.expires_at,
          users.id,
          users.role,
          users.active
        FROM sessions
        INNER JOIN users
          ON users.id = sessions.user_id
        WHERE sessions.token_hash = ?
        LIMIT 1
      `)
      .get(tokenHash) as
      | {
          expires_at: string;
          id: number;
          role: string;
          active: number;
        }
      | undefined;

    if (!session) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid or expired session.",
        },
        { status: 401 }
      );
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

      return NextResponse.json(
        {
          success: false,
          error: "Session expired.",
        },
        { status: 401 }
      );
    }

    if (!session.active) {
      return NextResponse.json(
        {
          success: false,
          error: "This account has been deactivated.",
        },
        { status: 403 }
      );
    }

    if (session.role.toLowerCase() !== "owner") {
      return NextResponse.json(
        {
          success: false,
          error: "Owner access required.",
        },
        { status: 403 }
      );
    }

    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-");

    temporaryBackupPath = path.join(
      os.tmpdir(),
      `my-shop-backup-${session.id}-${Date.now()}.db`
    );

    await db.backup(temporaryBackupPath);

    const backup = await fs.readFile(temporaryBackupPath);

    return new NextResponse(backup, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="my-shop-backup-${timestamp}.db"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
      },
    });
  } catch (error) {
    console.error("Database backup failed:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to create a database backup.",
      },
      { status: 500 }
    );
  } finally {
    if (temporaryBackupPath) {
      try {
        await fs.unlink(temporaryBackupPath);
      } catch {
        // The temporary file may already have been removed.
      }
    }
  }
}
