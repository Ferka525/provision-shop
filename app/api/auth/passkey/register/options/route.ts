import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  generateRegistrationOptions,
} from "@simplewebauthn/server";
import { isoUint8Array } from "@simplewebauthn/server/helpers";

import db from "@/lib/db";

const RP_ID_FALLBACK = "localhost";

function getRpId(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0];
  return host || RP_ID_FALLBACK;
}

function getAuthenticatedUser(request: NextRequest) {
  const sessionToken = request.cookies.get("shop_session")?.value;

  if (!sessionToken) {
    return undefined;
  }

  const tokenHash = crypto
    .createHash("sha256")
    .update(sessionToken)
    .digest("hex");

  const now = new Date().toISOString();

  db.prepare(`
    DELETE FROM sessions
    WHERE expires_at <= ?
  `).run(now);

  return db
    .prepare(`
      SELECT
        u.id,
        u.name,
        u.username,
        u.role,
        u.active
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
        AND s.expires_at > ?
      LIMIT 1
    `)
    .get(tokenHash, now) as
    | {
        id: number;
        name: string;
        username: string;
        role: string;
        active: number;
      }
    | undefined;
}

export async function POST(request: NextRequest) {
  try {
    const user = getAuthenticatedUser(request);

    if (!user) {
      return NextResponse.json(
        {
          error: "You must be signed in before enabling Face ID.",
        },
        { status: 401 }
      );
    }

    if (Number(user.active) !== 1) {
      return NextResponse.json(
        {
          error: "This account is inactive. Contact the owner.",
        },
        { status: 403 }
      );
    }

    const rpID = getRpId(request);

    const existingPasskeys = db
      .prepare(`
        SELECT
          credential_id,
          transports
        FROM passkeys
        WHERE user_id = ?
        ORDER BY id ASC
      `)
      .all(user.id) as Array<{
      credential_id: string;
      transports: string | null;
    }>;

    const excludeCredentials = existingPasskeys.map((passkey) => {
      let transports:
        | ("ble" | "hybrid" | "internal" | "nfc" | "usb")[]
        | undefined;

      if (passkey.transports) {
        try {
          transports = JSON.parse(passkey.transports);
        } catch {
          transports = undefined;
        }
      }

      return {
        id: passkey.credential_id,
        transports,
      };
    });

    const shopSettings = db
      .prepare(`
        SELECT shop_name
        FROM settings
        WHERE id = 1
        LIMIT 1
      `)
      .get() as { shop_name: string } | undefined;

    const options = await generateRegistrationOptions({
      rpName: shopSettings?.shop_name || "My Shop",
      rpID,
      userID: isoUint8Array.fromUTF8String(String(user.id)),
      userName: user.username,
      attestationType: "none",
      excludeCredentials,
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
        authenticatorAttachment: "platform",
      },
    });

    const challengeToken = crypto.randomBytes(32).toString("hex");

    const challengeHash = crypto
      .createHash("sha256")
      .update(challengeToken)
      .digest("hex");

    db.prepare(`
      CREATE TABLE IF NOT EXISTS webauthn_challenges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT UNIQUE NOT NULL,
        user_id INTEGER,
        challenge TEXT NOT NULL,
        type TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    db.prepare(`
      DELETE FROM webauthn_challenges
      WHERE type = 'registration'
        AND user_id = ?
    `).run(user.id);

    const expiresAt = new Date(
      Date.now() + 5 * 60 * 1000
    ).toISOString();

    db.prepare(`
      INSERT INTO webauthn_challenges (
        token_hash,
        user_id,
        challenge,
        type,
        expires_at
      )
      VALUES (?, ?, ?, 'registration', ?)
    `).run(
      challengeHash,
      user.id,
      options.challenge,
      expiresAt
    );

    const response = NextResponse.json({
      options,
    });

    response.cookies.set("shop_passkey_challenge", challengeToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 5 * 60,
      path: "/",
    });

    return response;
  } catch (error) {
    console.error(
      "Passkey registration options error:",
      error
    );

    return NextResponse.json(
      {
        error: "Unable to start Face ID setup.",
      },
      { status: 500 }
    );
  }
}
