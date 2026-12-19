// My Shop: safe database backup
// Uses SQLite's online backup API, so recent changes in shop.db-wal
// are included. Safe to run while the app is running.
// The live database is only read, never modified.

const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const KEEP = 7;
const projectDir = path.join(__dirname, "..");
const dbPath = path.join(projectDir, "data", "shop.db");
const backupDir = path.join(projectDir, "backups");

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function main() {
  if (!fs.existsSync(dbPath)) {
    console.error(`ERROR: Database not found: ${dbPath}`);
    process.exit(1);
  }

  fs.mkdirSync(backupDir, { recursive: true });
  const dest = path.join(backupDir, `shop-backup-${stamp()}.db`);

  // 1. Create the backup
  const live = new Database(dbPath, { fileMustExist: true });
  try {
    await live.backup(dest);
  } finally {
    live.close();
  }

  // Make the copy a single self-contained file (no -wal / -shm files).
  const copy = new Database(dest, { fileMustExist: true });
  try {
    copy.pragma("journal_mode = DELETE");
  } finally {
    copy.close();
  }

  // 2. Verify the backup is a healthy database
  const check = new Database(dest, { readonly: true, fileMustExist: true });
  try {
    const integrity = check.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new Error(`Integrity check failed: ${integrity}`);
    const products = check.prepare("SELECT COUNT(*) AS n FROM products").get().n;
    const sales = check.prepare("SELECT COUNT(*) AS n FROM sales").get().n;
    console.log(`Backup OK: ${path.basename(dest)} (${products} products, ${sales} sales)`);
  } finally {
    check.close();
  }

  // 3. Keep only the newest backups
  const old = fs
    .readdirSync(backupDir)
    .filter((f) => /^shop-backup-.*\.db$/.test(f))
    .map((f) => ({ f, t: fs.statSync(path.join(backupDir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(KEEP);

  for (const { f } of old) {
    fs.unlinkSync(path.join(backupDir, f));
    console.log(`Removed old backup: ${f}`);
  }

  // 4. Tidy up side files left by older versions of this script.
  for (const f of fs.readdirSync(backupDir)) {
    const match = /^(shop-backup-.*\.db)-(wal|shm)$/.exec(f);
    if (!match) continue;
    const mainFile = path.join(backupDir, match[1]);
    const sideFile = path.join(backupDir, f);
    try {
      if (!fs.existsSync(mainFile)) {
        fs.unlinkSync(sideFile);
      } else if (match[2] === "wal" && fs.statSync(sideFile).size === 0) {
        fs.unlinkSync(sideFile);
      } else if (match[2] === "shm") {
        fs.unlinkSync(sideFile);
      }
    } catch {
      // A file in use is simply left for next time.
    }
  }
}

main().catch((err) => {
  console.error("ERROR: Backup failed:", err.message);
  process.exit(1);
});
