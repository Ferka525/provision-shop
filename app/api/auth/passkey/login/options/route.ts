import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  generateAuthenticationOptions,
} from "@simplewebauthn/server";

import db from "@/lib/db";

const RP_ID_FALLBACK = "localhost";

function getRpId(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0];

  return host || RP_ID_FALLBACK;
}

export async function POST(request: NextRequest) {
  try {
    const rpID = getRpId(request);

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "required",
      allowCredentials: [],
    });

    const challengeToken = crypto.randomBytes(32).toString("hex");

    const challengeHash = crypto
      .createHash("sha256")
      .update(challengeToken)
      .digest("hex");

    db.prepare(
      `
      CREATE TABLE IF NOT EXISTS webauthn_challenges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT UNIQUE NOT NULL,
        user_id INTEGER,
        challenge TEXT NOT NULL,
        type TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
      `
    ).run();

    // Only remove EXPIRED sign-in challenges. Removing all of them let
    // one person's Face ID attempt cancel everyone else's.
    db.prepare(
      `
      DELETE FROM webauthn_challenges
      WHERE type = 'authentication'
        AND expires_at <= ?
      `
    ).run(new Date().toISOString());

    // Cap how many pending sign-ins can pile up.
    db.prepare(
      `
      DELETE FROM webauthn_challenges
      WHERE type = 'authentication'
        AND id NOT IN (
          SELECT id FROM webauthn_challenges
          WHERE type = 'authentication'
          ORDER BY id DESC
          LIMIT 100
        )
      `
    ).run();

    const expiresAt = new Date(
      Date.now() + 5 * 60 * 1000
    ).toISOString();

    db.prepare(
      `
      INSERT INTO webauthn_challenges (
        token_hash,
        user_id,
        challenge,
        type,
        expires_at
      )
      VALUES (?, NULL, ?, 'authentication', ?)
      `
    ).run(
      challengeHash,
      options.challenge,
      expiresAt
    );

    const response = NextResponse.json({
      options,
    });

    response.cookies.set(
      "shop_passkey_challenge",
      challengeToken,
      {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 5 * 60,
        path: "/",
      }
    );

    return response;
  } catch (error) {
    console.error(
      "Passkey authentication options error:",
      error
    );

    return NextResponse.json(
      {
        error: "Unable to start Face ID sign-in.",
      },
      { status: 500 }
    );
  }
}