# Provision Shop Manager

A shop management system for a small provision store: sales, stock, expenses, reports and staff, running on the shop computer and used from a phone as an installable web app.

<!-- Add screenshots to docs/screenshots and uncomment:
![Dashboard](docs/screenshots/dashboard.png)
![Sales](docs/screenshots/sales.png)
-->

## Features

- **Sales and receipts:** record sales, browse sales history, and print receipts from the phone app.
- **Inventory:** add products, receive stock, adjust stock with reasons, see low-stock items, and import products from an Excel sheet.
- **Expenses and reports:** log expenses and view reports across sales, stock and spending.
- **Dashboard:** a daily overview of how the shop is doing.
- **Roles:** an owner account with full access and staff accounts with limited access, plus a staff activity log.
- **Secure sign-in:** password login with hashed, HTTP-only session cookies, rate limiting, and Face ID or passkey login on iPhone using WebAuthn.
- **Backups:** one-click and scheduled SQLite backups that are verified after copying, keeping the most recent ones.
- **Phone app:** installable as a PWA, reachable privately over Tailscale.

## Tech stack

Next.js, React, TypeScript, Tailwind CSS, SQLite (`better-sqlite3`), SimpleWebAuthn, `xlsx`.

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. The SQLite database is created in `data/` on first run and is not stored in the repo.

Face ID and passkeys need HTTPS or a trusted origin, so test them over Tailscale or a deployed URL.

## Documentation

- [Operations guide](docs/OPERATIONS.md): daily workflow, backups, troubleshooting, updating.
- [Technical handoff spec](docs/HANDOFF_SPEC.md): architecture and implementation details.

## First run

On a fresh database the app creates an `owner` and a `ferka` (staff) account. Set `SHOP_OWNER_PASSWORD` and `SHOP_STAFF_PASSWORD` before the first start to choose their passwords. If you don't, random ones are printed once in the terminal. Change them after signing in. Existing databases keep their current passwords.
