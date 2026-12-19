import Database from "better-sqlite3";
import path from "path";
import fs from "fs";
import crypto from "crypto";

const dataDirectory = path.join(process.cwd(), "data");

if (!fs.existsSync(dataDirectory)) {
  fs.mkdirSync(dataDirectory, { recursive: true });
}

const databasePath = path.join(dataDirectory, "shop.db");

const db = new Database(databasePath);

db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff',
    username TEXT UNIQUE,
    password_hash TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    buying_price REAL NOT NULL DEFAULT 0,
    selling_price REAL NOT NULL DEFAULT 0,
    stock INTEGER NOT NULL DEFAULT 0,
    low_stock_level INTEGER NOT NULL DEFAULT 5,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    payment_method TEXT NOT NULL,
    total REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    unit_price REAL NOT NULL,
    buying_price REAL NOT NULL,
    FOREIGN KEY (sale_id) REFERENCES sales(id),
    FOREIGN KEY (product_id) REFERENCES products(id)
  );

  CREATE TABLE IF NOT EXISTS stock_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    user_id INTEGER,
    type TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    reference_id INTEGER,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES products(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    amount REAL NOT NULL,
    description TEXT,
    user_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT UNIQUE NOT NULL,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    shop_name TEXT NOT NULL DEFAULT 'My Shop',
    receipt_footer TEXT NOT NULL DEFAULT 'Thank you for shopping with us. Please come again.',
    low_stock_threshold INTEGER NOT NULL DEFAULT 5,
    receipt_show_staff INTEGER NOT NULL DEFAULT 1,
    receipt_show_payment INTEGER NOT NULL DEFAULT 1,
    receipt_show_datetime INTEGER NOT NULL DEFAULT 1,
    owner_profile_image TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

// ---------------------------------------------------------
// SHOP SETTINGS MIGRATION
// ---------------------------------------------------------

// Older versions of the app stored settings as key/value pairs.
// The current settings API uses one structured settings row.
// Migrate the old format without deleting the existing shop.db.
const settingsColumns = db
  .prepare("PRAGMA table_info(settings)")
  .all() as Array<{ name: string }>;

const settingsColumnNames = new Set(
  settingsColumns.map((column) => column.name)
);

if (
  settingsColumnNames.has("key") &&
  settingsColumnNames.has("value") &&
  !settingsColumnNames.has("shop_name")
) {
  const legacySettings = db
    .prepare("SELECT key, value FROM settings")
    .all() as Array<{ key: string; value: string }>;

  const legacyValues = new Map(
    legacySettings.map((setting) => [setting.key, setting.value])
  );

  const shopName = legacyValues.get("shop_name") || "My Shop";
  const receiptFooter =
    legacyValues.get("receipt_footer") ||
    "Thank you for shopping with us. Please come again.";

  const parsedThreshold = Number(
    legacyValues.get("low_stock_threshold") || "5"
  );

  const lowStockThreshold =
    Number.isInteger(parsedThreshold) && parsedThreshold >= 0
      ? parsedThreshold
      : 5;

  const receiptShowStaff =
    legacyValues.get("receipt_show_staff") === "0" ? 0 : 1;

  const receiptShowPayment =
    legacyValues.get("receipt_show_payment") === "0" ? 0 : 1;

  const receiptShowDatetime =
    legacyValues.get("receipt_show_datetime") === "0" ? 0 : 1;

  db.transaction(() => {
    // Keep the old settings table as a legacy copy rather than deleting it.
    db.exec("ALTER TABLE settings RENAME TO settings_legacy");

    db.exec(`
      CREATE TABLE settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        shop_name TEXT NOT NULL DEFAULT 'My Shop',
        receipt_footer TEXT NOT NULL DEFAULT 'Thank you for shopping with us. Please come again.',
        low_stock_threshold INTEGER NOT NULL DEFAULT 5,
        receipt_show_staff INTEGER NOT NULL DEFAULT 1,
        receipt_show_payment INTEGER NOT NULL DEFAULT 1,
        receipt_show_datetime INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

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
      shopName,
      receiptFooter,
      lowStockThreshold,
      receiptShowStaff,
      receiptShowPayment,
      receiptShowDatetime
    );
  })();
}

const currentSettingsColumns = db
  .prepare("PRAGMA table_info(settings)")
  .all() as Array<{ name: string }>;

const currentSettingsColumnNames = new Set(
  currentSettingsColumns.map((column) => column.name)
);

if (!currentSettingsColumnNames.has("shop_name")) {
  throw new Error(
    "Shop settings table has an unsupported structure. Existing data was not modified."
  );
}

const settingsRowCount = db
  .prepare("SELECT COUNT(*) AS count FROM settings")
  .get() as { count: number };

if (settingsRowCount.count === 0) {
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
}

// Add owner profile image without recreating or deleting the existing database.
const currentSettingsColumnsForProfile = db
  .prepare("PRAGMA table_info(settings)")
  .all() as Array<{ name: string }>;

if (!currentSettingsColumnsForProfile.some((column) => column.name === "owner_profile_image")) {
  db.exec(`ALTER TABLE settings ADD COLUMN owner_profile_image TEXT;`);
}

// ---------------------------------------------------------
// DATABASE MIGRATIONS
// ---------------------------------------------------------

const userColumns = db
  .prepare("PRAGMA table_info(users)")
  .all() as Array<{ name: string }>;

const hasPasswordHash = userColumns.some(
  (column) => column.name === "password_hash"
);

if (!hasPasswordHash) {
  db.exec(`
    ALTER TABLE users
    ADD COLUMN password_hash TEXT;
  `);
}

// Add account status to existing databases without removing or recreating data.
const hasActive = userColumns.some(
  (column) => column.name === "active"
);

if (!hasActive) {
  db.exec(`
    ALTER TABLE users
    ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
  `);
}

const stockMovementColumns = db
  .prepare("PRAGMA table_info(stock_movements)")
  .all() as Array<{ name: string }>;

const hasStockMovementUserId = stockMovementColumns.some(
  (column) => column.name === "user_id"
);

if (!hasStockMovementUserId) {
  db.exec(`
    ALTER TABLE stock_movements
    ADD COLUMN user_id INTEGER
    REFERENCES users(id);
  `);
}

// ---------------------------------------------------------
// PASSKEYS AND OWNER ACTION VERIFICATION
// ---------------------------------------------------------

// Passkeys (Face ID) already exist in the live database. Declaring the
// table here means a fresh install gets it too. IF NOT EXISTS leaves
// the existing table and its data untouched.
db.exec(`
  CREATE TABLE IF NOT EXISTS passkeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    credential_id TEXT UNIQUE NOT NULL,
    public_key TEXT NOT NULL,
    counter INTEGER NOT NULL DEFAULT 0,
    transports TEXT,
    device_name TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// One-time passes for sensitive owner actions such as Clear Logs.
// A pass is created only after the server checks the owner's password
// or Face ID. It is tied to one user and one purpose, expires quickly,
// and is marked used so it cannot be replayed.
db.exec(`
  CREATE TABLE IF NOT EXISTS action_verifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT UNIQUE NOT NULL,
    user_id INTEGER NOT NULL,
    purpose TEXT NOT NULL,
    method TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    used_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
`);

// ---------------------------------------------------------
// PASSWORD HASHING
// ---------------------------------------------------------

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");

  const hash = crypto
    .scryptSync(password, salt, 64)
    .toString("hex");

  return `${salt}:${hash}`;
}

// Initial passwords for the first-run accounts. Set SHOP_OWNER_PASSWORD and
// SHOP_STAFF_PASSWORD (at least 6 characters) in the environment to choose
// them. If unset, a random password is generated and printed once to the
// console. Existing accounts keep their current passwords.
function initialPassword(username: "owner" | "ferka"): string {
  const fromEnv =
    username === "owner"
      ? process.env.SHOP_OWNER_PASSWORD
      : process.env.SHOP_STAFF_PASSWORD;

  if (fromEnv && fromEnv.length >= 6) {
    return fromEnv;
  }

  const generated = crypto.randomBytes(9).toString("base64url");
  console.log(
    `[setup] Initial password for "${username}": ${generated} (change it after signing in)`
  );
  return generated;
}

// ---------------------------------------------------------
// USER SETUP
// ---------------------------------------------------------

function setupUsers() {
  const userCount = db
    .prepare("SELECT COUNT(*) as count FROM users")
    .get() as { count: number };

  // Create the initial users if the database is empty.
  if (userCount.count === 0) {
    db.prepare(`
      INSERT INTO users (
        name,
        role,
        username,
        password_hash,
        active
      )
      VALUES (?, ?, ?, ?, ?)
    `).run(
      "Ferka",
      "staff",
      "ferka",
      hashPassword(initialPassword("ferka")),
      1
    );

    db.prepare(`
      INSERT INTO users (
        name,
        role,
        username,
        password_hash,
        active
      )
      VALUES (?, ?, ?, ?, ?)
    `).run(
      "Owner",
      "owner",
      "owner",
      hashPassword(initialPassword("owner")),
      1
    );

    return;
  }

  // -------------------------------------------------------
  // RENAME OLD JOHN ACCOUNT TO FERKA
  // -------------------------------------------------------

  const oldJohn = db
    .prepare(`
      SELECT id
      FROM users
      WHERE username = 'john'
      LIMIT 1
    `)
    .get() as { id: number } | undefined;

  const existingFerka = db
    .prepare(`
      SELECT id
      FROM users
      WHERE username = 'ferka'
      LIMIT 1
    `)
    .get() as { id: number } | undefined;

  if (oldJohn && !existingFerka) {
    db.prepare(`
      UPDATE users
      SET
        name = ?,
        username = ?,
        role = ?
      WHERE id = ?
    `).run(
      "Ferka",
      "ferka",
      "staff",
      oldJohn.id
    );
  }

  // -------------------------------------------------------
  // MAKE SURE FERKA ACCOUNT EXISTS
  // -------------------------------------------------------

  const ferka = db
    .prepare(`
      SELECT id
      FROM users
      WHERE username = 'ferka'
      LIMIT 1
    `)
    .get() as { id: number } | undefined;

  if (!ferka) {
    db.prepare(`
      INSERT INTO users (
        name,
        role,
        username,
        password_hash,
        active
      )
      VALUES (?, ?, ?, ?, ?)
    `).run(
      "Ferka",
      "staff",
      "ferka",
      hashPassword(initialPassword("ferka")),
      1
    );
  } else {
    // Preserve the existing account details and password.
    // Passwords may be changed later through Staff Management.
    db.prepare(`
      UPDATE users
      SET
        name = ?,
        role = ?
      WHERE id = ?
    `).run(
      "Ferka",
      "staff",
      ferka.id
    );

    const ferkaPassword = db
      .prepare(`
        SELECT password_hash
        FROM users
        WHERE id = ?
      `)
      .get(ferka.id) as { password_hash: string | null } | undefined;

    if (!ferkaPassword?.password_hash) {
      db.prepare(`
        UPDATE users
        SET password_hash = ?
        WHERE id = ?
      `).run(hashPassword(initialPassword("ferka")), ferka.id);
    }
  }

  // -------------------------------------------------------
  // MAKE SURE OWNER ACCOUNT EXISTS
  // -------------------------------------------------------

  const owner = db
    .prepare(`
      SELECT id
      FROM users
      WHERE username = 'owner'
      LIMIT 1
    `)
    .get() as { id: number } | undefined;

  if (!owner) {
    db.prepare(`
      INSERT INTO users (
        name,
        role,
        username,
        password_hash,
        active
      )
      VALUES (?, ?, ?, ?, ?)
    `).run(
      "Owner",
      "owner",
      "owner",
      hashPassword(initialPassword("owner")),
      1
    );
  } else {
    // Preserve the existing account details and password.
    // Passwords may be changed later through Staff Management.
    db.prepare(`
      UPDATE users
      SET
        name = ?,
        role = ?
      WHERE id = ?
    `).run(
      "Owner",
      "owner",
      owner.id
    );

    const ownerPassword = db
      .prepare(`
        SELECT password_hash
        FROM users
        WHERE id = ?
      `)
      .get(owner.id) as { password_hash: string | null } | undefined;

    if (!ownerPassword?.password_hash) {
      db.prepare(`
        UPDATE users
        SET password_hash = ?
        WHERE id = ?
      `).run(hashPassword(initialPassword("owner")), owner.id);
    }
  }
}

// ---------------------------------------------------------
// PRODUCTS AND INITIAL STOCK
// ---------------------------------------------------------

function seedDatabase() {
  setupUsers();

  const productCount = db
    .prepare("SELECT COUNT(*) as count FROM products")
    .get() as { count: number };

  if (productCount.count === 0) {
    const products = [
      ["Milo 400g", "Beverages", 25, 30, 4, 5],
      ["Sugar 1kg", "Groceries", 18, 22, 3, 5],
      ["Indomie", "Food", 5, 7, 6, 10],
      ["Water 750ml", "Beverages", 2, 3, 42, 10],
      ["Cooking Oil 1L", "Groceries", 22, 27, 5, 5],
      ["Bread", "Food", 8, 10, 18, 5],
      ["Milk 400g", "Beverages", 14, 18, 12, 5],
      ["Biscuits", "Food", 3, 5, 25, 10],
    ];

    const owner = db
      .prepare(`
        SELECT id
        FROM users
        WHERE username = 'owner'
        LIMIT 1
      `)
      .get() as { id: number };

    const insertProduct = db.prepare(`
      INSERT INTO products (
        name,
        category,
        buying_price,
        selling_price,
        stock,
        low_stock_level
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const insertMovement = db.prepare(`
      INSERT INTO stock_movements (
        product_id,
        user_id,
        type,
        quantity,
        note
      )
      VALUES (?, ?, ?, ?, ?)
    `);

    const transaction = db.transaction(() => {
      for (const product of products) {
        const result = insertProduct.run(...product);

        insertMovement.run(
          result.lastInsertRowid,
          owner.id,
          "INITIAL_STOCK",
          product[4],
          "Initial demo stock"
        );
      }
    });

    transaction();
  }
}

// ---------------------------------------------------------
// SHOP SETTINGS
// ---------------------------------------------------------

// Settings are migrated and initialized above, before the database is exported.
function setupSettings() {
  const settings = db
    .prepare(`
      SELECT id
      FROM settings
      WHERE id = 1
      LIMIT 1
    `)
    .get() as { id: number } | undefined;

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
  }
}

seedDatabase();
setupSettings();

export default db;