import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import db from "@/lib/db";

type SettingsRow = {
  shop_name: string;
  receipt_footer: string;
  low_stock_threshold: number;
  receipt_show_staff: number;
  receipt_show_payment: number;
  receipt_show_datetime: number;
  owner_profile_image: string | null;
};

function getSessionUser(request: NextRequest) {
  const token = request.cookies.get("shop_session")?.value;

  if (!token) {
    return null;
  }

  const tokenHash = crypto
    .createHash("sha256")
    .update(token)
    .digest("hex");

  const session = db
    .prepare(`
      SELECT
        s.user_id,
        s.expires_at,
        u.name,
        u.role,
        u.active
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
      LIMIT 1
    `)
    .get(tokenHash) as
    | {
        user_id: number;
        expires_at: string;
        name: string;
        role: string;
        active: number;
      }
    | undefined;

  if (!session) {
    return null;
  }

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }

  if (!session.active) {
    return null;
  }

  return session;
}

function requireOwner(request: NextRequest) {
  const session = getSessionUser(request);

  if (!session) {
    return {
      response: NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      ),
    };
  }

  if (session.role.toLowerCase() !== "owner") {
    return {
      response: NextResponse.json(
        { error: "Owner access required." },
        { status: 403 }
      ),
    };
  }

  return { session };
}

function readSettings() {
  const settings = db
    .prepare(`
      SELECT
        shop_name,
        receipt_footer,
        low_stock_threshold,
        receipt_show_staff,
        receipt_show_payment,
        receipt_show_datetime,
        owner_profile_image
      FROM settings
      WHERE id = 1
      LIMIT 1
    `)
    .get() as SettingsRow | undefined;

  if (!settings) {
    db.prepare(`
      INSERT INTO settings (
        id,
        shop_name,
        receipt_footer,
        low_stock_threshold,
        receipt_show_staff,
        receipt_show_payment,
        receipt_show_datetime
      )
      VALUES (1, ?, ?, ?, ?, ?, ?)
    `).run(
      "My Shop",
      "Thank you for shopping with us. Please come again.",
      5,
      1,
      1,
      1
    );

    return db
      .prepare(`
        SELECT
          shop_name,
          receipt_footer,
          low_stock_threshold,
          receipt_show_staff,
          receipt_show_payment,
          receipt_show_datetime,
          owner_profile_image
        FROM settings
        WHERE id = 1
        LIMIT 1
      `)
      .get() as SettingsRow;
  }

  return settings;
}

function formatSettings(settings: SettingsRow) {
  return {
    shopName: settings.shop_name,
    receiptFooter: settings.receipt_footer,
    lowStockThreshold: settings.low_stock_threshold,
    receiptShowStaff: Boolean(settings.receipt_show_staff),
    receiptShowPayment: Boolean(settings.receipt_show_payment),
    receiptShowDatetime: Boolean(settings.receipt_show_datetime),
    ownerProfileImage: settings.owner_profile_image || "",
  };
}

export async function GET(request: NextRequest) {
  const auth = requireOwner(request);

  if ("response" in auth) {
    return auth.response;
  }

  try {
    const settings = readSettings();

    return NextResponse.json({
      settings: formatSettings(settings),
    });
  } catch (error) {
    console.error("GET /api/settings error:", error);

    return NextResponse.json(
      { error: "Failed to load shop settings." },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  const auth = requireOwner(request);

  if ("response" in auth) {
    return auth.response;
  }

  try {
    const body = await request.json();

    const shopName =
      typeof body.shopName === "string" ? body.shopName.trim() : "";

    const receiptFooter =
      typeof body.receiptFooter === "string"
        ? body.receiptFooter.trim()
        : "";

    const lowStockThreshold = Number(body.lowStockThreshold);

    const receiptShowStaff = Boolean(body.receiptShowStaff);
    const receiptShowPayment = Boolean(body.receiptShowPayment);
    const receiptShowDatetime = Boolean(body.receiptShowDatetime);
    const ownerProfileImage =
      typeof body.ownerProfileImage === "string" ? body.ownerProfileImage.trim() : "";

    if (ownerProfileImage && !/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(ownerProfileImage)) {
      return NextResponse.json({ error: "Profile picture must be a supported image." }, { status: 400 });
    }

    if (ownerProfileImage.length > 3_000_000) {
      return NextResponse.json({ error: "Profile picture is too large." }, { status: 400 });
    }

    if (!shopName) {
      return NextResponse.json(
        { error: "Shop name is required." },
        { status: 400 }
      );
    }

    if (shopName.length > 100) {
      return NextResponse.json(
        { error: "Shop name must be 100 characters or fewer." },
        { status: 400 }
      );
    }

    if (receiptFooter.length > 250) {
      return NextResponse.json(
        { error: "Receipt footer must be 250 characters or fewer." },
        { status: 400 }
      );
    }

    if (
      !Number.isInteger(lowStockThreshold) ||
      lowStockThreshold < 0 ||
      lowStockThreshold > 100000
    ) {
      return NextResponse.json(
        {
          error:
            "Low-stock threshold must be a whole number between 0 and 100000.",
        },
        { status: 400 }
      );
    }

    readSettings();

    db.prepare(`
      UPDATE settings
      SET
        shop_name = ?,
        receipt_footer = ?,
        low_stock_threshold = ?,
        receipt_show_staff = ?,
        receipt_show_payment = ?,
        receipt_show_datetime = ?,
        owner_profile_image = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = 1
    `).run(
      shopName,
      receiptFooter,
      lowStockThreshold,
      receiptShowStaff ? 1 : 0,
      receiptShowPayment ? 1 : 0,
      receiptShowDatetime ? 1 : 0,
      ownerProfileImage || null
    );

    const updatedSettings = readSettings();

    return NextResponse.json({
      message: "Shop settings saved successfully.",
      settings: formatSettings(updatedSettings),
    });
  } catch (error) {
    console.error("PUT /api/settings error:", error);

    return NextResponse.json(
      { error: "Failed to save shop settings." },
      { status: 500 }
    );
  }
}