import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  verifyRegistrationResponse,
} from "@simplewebauthn/server";

import db from "@/lib/db";

const RP_ID_FALLBACK = "localhost";

function getRpId(request: NextRequest) {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    .trim();

  const host =
    forwardedHost ||
    request.headers.get("host")?.split(":")[0] ||
    RP_ID_FALLBACK;

  return host;
}

function getExpectedOrigin(request: NextRequest) {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    .trim();

  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    .trim();

  const host =
    forwardedHost ||
    request.headers.get("host") ||
    request.nextUrl.host;

  const protocol =
    forwardedProto ||
    request.nextUrl.protocol.replace(":", "");

  return `${protocol}://${host}`;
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

    const challengeToken =
      request.cookies.get("shop_passkey_challenge")?.value;

    if (!challengeToken) {
      return NextResponse.json(
        {
          error:
            "Face ID setup has expired. Please try again.",
        },
        { status: 400 }
      );
    }

    const challengeHash = crypto
      .createHash("sha256")
      .update(challengeToken)
      .digest("hex");

    const challenge = db
      .prepare(`
        SELECT
          id,
          user_id,
          challenge,
          expires_at
        FROM webauthn_challenges
        WHERE token_hash = ?
          AND type = 'registration'
        LIMIT 1
      `)
      .get(challengeHash) as
      | {
          id: number;
          user_id: number;
          challenge: string;
          expires_at: string;
        }
      | undefined;

    if (!challenge) {
      return NextResponse.json(
        {
          error:
            "Face ID setup could not be verified. Please try again.",
        },
        { status: 400 }
      );
    }

    if (challenge.user_id !== user.id) {
      db.prepare(
        "DELETE FROM webauthn_challenges WHERE id = ?"
      ).run(challenge.id);

      return NextResponse.json(
        {
          error:
            "Face ID setup does not belong to the signed-in account.",
        },
        { status: 403 }
      );
    }

    if (
      new Date(challenge.expires_at).getTime() <=
      Date.now()
    ) {
      db.prepare(
        "DELETE FROM webauthn_challenges WHERE id = ?"
      ).run(challenge.id);

      return NextResponse.json(
        {
          error:
            "Face ID setup has expired. Please try again.",
        },
        { status: 400 }
      );
    }

    const body = await request.json();

    if (!body?.id) {
      return NextResponse.json(
        {
          error: "No passkey credential was provided.",
        },
        { status: 400 }
      );
    }

    const verification = await verifyRegistrationResponse({
      response: body,
      expectedChallenge: challenge.challenge,
      expectedOrigin: getExpectedOrigin(request),
      expectedRPID: getRpId(request),
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json(
        {
          error:
            "Face ID verification failed. Please try again.",
        },
        { status: 400 }
      );
    }

    const { credential } = verification.registrationInfo;

    const existing = db
      .prepare(`
        SELECT id
        FROM passkeys
        WHERE credential_id = ?
        LIMIT 1
      `)
      .get(credential.id) as { id: number } | undefined;

    if (existing) {
      db.prepare(
        "DELETE FROM webauthn_challenges WHERE id = ?"
      ).run(challenge.id);

      return NextResponse.json({
        success: true,
        alreadyRegistered: true,
        message: "Face ID is already enabled on this iPhone.",
      });
    }

    db.prepare(`
      INSERT INTO passkeys (
        user_id,
        credential_id,
        public_key,
        counter,
        transports,
        device_name
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      user.id,
      credential.id,
      Buffer.from(credential.publicKey).toString("base64url"),
      credential.counter,
      credential.transports
        ? JSON.stringify(credential.transports)
        : null,
      "iPhone"
    );

    db.prepare(
      "DELETE FROM webauthn_challenges WHERE id = ?"
    ).run(challenge.id);

    return NextResponse.json({
      success: true,
      message: "Face ID has been enabled on this iPhone.",
    });
  } catch (error) {
    console.error(
      "Passkey registration verification error:",
      error
    );

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to complete Face ID setup.",
      },
      { status: 400 }
    );
  }
}
