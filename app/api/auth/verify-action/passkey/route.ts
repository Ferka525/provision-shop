import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";

import db from "@/lib/db";
import {
  getSessionUser,
  isOwner,
  isActionPurpose,
  issueActionPass,
  setActionPassCookie,
} from "@/lib/action-verification";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/auth/verify-action/passkey
//
// Two steps, same URL:
//   { step: "options" }                         -> Face ID challenge
//   { step: "verify", purpose, response }       -> checks Face ID, issues pass
//
// Only the logged-in owner can use this, and only the owner's own
// passkeys are accepted. It does NOT create a new login session, and it
// does not touch the normal Face ID sign-in routes.

const CHALLENGE_COOKIE = "shop_action_challenge";
const CHALLENGE_MINUTES = 5;

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

// Same host/origin logic as the working Face ID sign-in route.
function getRpId(request: NextRequest) {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    .trim();

  return (
    forwardedHost?.split(":")[0] ||
    request.headers.get("host")?.split(":")[0] ||
    "localhost"
  );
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
    forwardedHost || request.headers.get("host") || request.nextUrl.host;

  const protocol =
    forwardedProto || request.nextUrl.protocol.replace(":", "");

  return `${protocol}://${host}`;
}

type Transport = "ble" | "hybrid" | "internal" | "nfc" | "usb";

function parseTransports(value: string | null): Transport[] | undefined {
  if (!value) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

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
        { success: false, error: "Only the owner can do this." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));

    // ======================================================
    // STEP 1: OPTIONS
    // ======================================================
    if (body.step === "options") {
      const ownerPasskeys = db
        .prepare(`
          SELECT credential_id, transports
          FROM passkeys
          WHERE user_id = ?
        `)
        .all(user.id) as Array<{
        credential_id: string;
        transports: string | null;
      }>;

      if (ownerPasskeys.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Face ID is not set up for the owner account on any device. Use the owner password instead.",
          },
          { status: 400 }
        );
      }

      const options = await generateAuthenticationOptions({
        rpID: getRpId(request),
        userVerification: "required",
        allowCredentials: ownerPasskeys.map((passkey) => ({
          id: passkey.credential_id,
          transports: parseTransports(passkey.transports),
        })),
      });

      const challengeToken = crypto.randomBytes(32).toString("hex");
      const expiresAt = new Date(
        Date.now() + CHALLENGE_MINUTES * 60 * 1000
      ).toISOString();

      db.transaction(() => {
        // Separate type so this never interferes with Face ID sign-in.
        db.prepare(`
          DELETE FROM webauthn_challenges
          WHERE type = 'action' AND (user_id = ? OR expires_at <= ?)
        `).run(user.id, new Date().toISOString());

        db.prepare(`
          INSERT INTO webauthn_challenges (
            token_hash,
            user_id,
            challenge,
            type,
            expires_at
          )
          VALUES (?, ?, ?, 'action', ?)
        `).run(sha256(challengeToken), user.id, options.challenge, expiresAt);
      })();

      const response = NextResponse.json({ success: true, options });

      response.cookies.set({
        name: CHALLENGE_COOKIE,
        value: challengeToken,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/api/auth/verify-action",
        maxAge: CHALLENGE_MINUTES * 60,
      });

      return response;
    }

    // ======================================================
    // STEP 2: VERIFY
    // ======================================================
    if (body.step === "verify") {
      if (!isActionPurpose(body.purpose)) {
        return NextResponse.json(
          { success: false, error: "Invalid verification request." },
          { status: 400 }
        );
      }

      const assertion = body.response;

      if (!assertion?.id) {
        return NextResponse.json(
          { success: false, error: "No Face ID response was provided." },
          { status: 400 }
        );
      }

      const challengeToken = request.cookies.get(CHALLENGE_COOKIE)?.value;

      if (!challengeToken) {
        return NextResponse.json(
          { success: false, error: "Face ID check expired. Please try again." },
          { status: 400 }
        );
      }

      const challenge = db
        .prepare(`
          SELECT id, challenge, expires_at
          FROM webauthn_challenges
          WHERE token_hash = ?
            AND type = 'action'
            AND user_id = ?
          LIMIT 1
        `)
        .get(sha256(challengeToken), user.id) as
        | { id: number; challenge: string; expires_at: string }
        | undefined;

      if (!challenge || new Date(challenge.expires_at).getTime() <= Date.now()) {
        if (challenge) {
          db.prepare("DELETE FROM webauthn_challenges WHERE id = ?").run(
            challenge.id
          );
        }

        return NextResponse.json(
          { success: false, error: "Face ID check expired. Please try again." },
          { status: 400 }
        );
      }

      // Challenge is single use, whatever happens next.
      db.prepare("DELETE FROM webauthn_challenges WHERE id = ?").run(
        challenge.id
      );

      // The passkey must belong to the logged-in owner.
      const passkey = db
        .prepare(`
          SELECT id, credential_id, public_key, counter, transports
          FROM passkeys
          WHERE credential_id = ? AND user_id = ?
          LIMIT 1
        `)
        .get(assertion.id, user.id) as
        | {
            id: number;
            credential_id: string;
            public_key: string;
            counter: number;
            transports: string | null;
          }
        | undefined;

      if (!passkey) {
        return NextResponse.json(
          {
            success: false,
            error: "This Face ID does not belong to the owner account.",
          },
          { status: 401 }
        );
      }

      const verification = await verifyAuthenticationResponse({
        response: assertion,
        expectedChallenge: challenge.challenge,
        expectedOrigin: getExpectedOrigin(request),
        expectedRPID: getRpId(request),
        requireUserVerification: true,
        credential: {
          id: passkey.credential_id,
          publicKey: Buffer.from(passkey.public_key, "base64url"),
          counter: passkey.counter,
          transports: parseTransports(passkey.transports),
        },
      });

      if (!verification.verified) {
        return NextResponse.json(
          { success: false, error: "Face ID verification failed." },
          { status: 401 }
        );
      }

      db.prepare(`UPDATE passkeys SET counter = ? WHERE id = ?`).run(
        verification.authenticationInfo.newCounter,
        passkey.id
      );

      const token = issueActionPass(user.id, body.purpose, "passkey");

      const response = NextResponse.json({
        success: true,
        message: "Owner verified.",
      });

      setActionPassCookie(response, token);

      response.cookies.set({
        name: CHALLENGE_COOKIE,
        value: "",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/api/auth/verify-action",
        maxAge: 0,
      });

      return response;
    }

    return NextResponse.json(
      { success: false, error: "Invalid verification step." },
      { status: 400 }
    );
  } catch (error) {
    console.error("Owner Face ID verification error:", error);

    return NextResponse.json(
      { success: false, error: "Face ID verification failed. Please try again." },
      { status: 500 }
    );
  }
}