import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  verifyAuthenticationResponse,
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

function createSession(userId: number) {
  const sessionToken = crypto.randomBytes(32).toString("hex");

  const tokenHash = crypto
    .createHash("sha256")
    .update(sessionToken)
    .digest("hex");

  const expiresAt = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  db.prepare(
    `
    INSERT INTO sessions (
      token_hash,
      user_id,
      expires_at
    )
    VALUES (?, ?, ?)
    `
  ).run(tokenHash, userId, expiresAt);

  return {
    sessionToken,
    expiresAt,
  };
}

export async function POST(request: NextRequest) {
  try {
    const challengeToken =
      request.cookies.get("shop_passkey_challenge")?.value;

    if (!challengeToken) {
      return NextResponse.json(
        {
          error:
            "Face ID sign-in has expired. Please try again.",
        },
        { status: 400 }
      );
    }

    const challengeHash = crypto
      .createHash("sha256")
      .update(challengeToken)
      .digest("hex");

    const challenge = db
      .prepare(
        `
        SELECT
          id,
          challenge,
          expires_at
        FROM webauthn_challenges
        WHERE token_hash = ?
          AND type = 'authentication'
        LIMIT 1
        `
      )
      .get(challengeHash) as
      | {
          id: number;
          challenge: string;
          expires_at: string;
        }
      | undefined;

    if (!challenge) {
      return NextResponse.json(
        {
          error:
            "Face ID sign-in could not be verified. Please try again.",
        },
        { status: 400 }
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
            "Face ID sign-in has expired. Please try again.",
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

    const passkey = db
      .prepare(
        `
        SELECT
          p.id,
          p.user_id,
          p.credential_id,
          p.public_key,
          p.counter,
          p.transports,
          u.name,
          u.role,
          u.username,
          u.active
        FROM passkeys p
        JOIN users u ON u.id = p.user_id
        WHERE p.credential_id = ?
        LIMIT 1
        `
      )
      .get(body.id) as
      | {
          id: number;
          user_id: number;
          credential_id: string;
          public_key: string;
          counter: number;
          transports: string | null;
          name: string;
          role: string;
          username: string;
          active: number;
        }
      | undefined;

    if (!passkey) {
      return NextResponse.json(
        {
          error:
            "This passkey is not registered with this shop.",
        },
        { status: 401 }
      );
    }

    if (!passkey.active) {
      return NextResponse.json(
        {
          error:
            "This account is inactive. Contact the owner.",
        },
        { status: 403 }
      );
    }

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

    const verification = await verifyAuthenticationResponse({
      response: body,
      expectedChallenge: challenge.challenge,
      expectedOrigin: getExpectedOrigin(request),
      expectedRPID: getRpId(request),
      requireUserVerification: true,
      credential: {
        id: passkey.credential_id,
        publicKey: Buffer.from(
          passkey.public_key,
          "base64url"
        ),
        counter: passkey.counter,
        transports,
      },
    });

    if (!verification.verified) {
      return NextResponse.json(
        {
          error:
            "Face ID verification failed. Please try again.",
        },
        { status: 401 }
      );
    }

    const { newCounter } =
      verification.authenticationInfo;

    db.prepare(
      `
      UPDATE passkeys
      SET counter = ?
      WHERE id = ?
      `
    ).run(newCounter, passkey.id);

    db.prepare(
      "DELETE FROM webauthn_challenges WHERE id = ?"
    ).run(challenge.id);

    db.prepare(
      `
      DELETE FROM sessions
      WHERE expires_at <= ?
      `
    ).run(new Date().toISOString());

    const { sessionToken, expiresAt } =
      createSession(passkey.user_id);

    const response = NextResponse.json({
      success: true,
      user: {
        id: passkey.user_id,
        name: passkey.name,
        role: passkey.role,
        username: passkey.username,
      },
    });

    response.cookies.set("shop_session", sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 7 * 24 * 60 * 60,
      expires: new Date(expiresAt),
      path: "/",
    });

    response.cookies.delete("shop_passkey_challenge");

    return response;
  } catch (error) {
    console.error(
      "Passkey authentication verification error:",
      error
    );

    return NextResponse.json(
      {
        error:
          "Unable to complete Face ID sign-in.",
      },
      { status: 500 }
    );
  }
}
