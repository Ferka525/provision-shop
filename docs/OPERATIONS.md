# My Shop: Operations Guide

A local provision-shop management system built with **Next.js,
TypeScript, React, Tailwind CSS, SQLite, better-sqlite3, and
SimpleWebAuthn**. It manages sales, inventory, expenses, reports, staff,
settings, receipts, authentication, iPhone Face ID/passkeys, and
database backups.

The current deployment is designed around a Windows shop computer and
private iPhone access through Tailscale.

------------------------------------------------------------------------

## 1. Quick Start

### Start the application

Open Command Prompt:

``` cmd
cd path\to\provision-shop
npm run dev
```

The computer can open:

``` text
http://localhost:3000
```

The current Windows network address is:

``` text
http://YOUR-TAILSCALE-IP:3000
```

Keep the terminal running while the application is in use.

### Stop the application

Press:

``` text
Ctrl + C
```

This stops Next.js only. It does **not** delete the database.

### Install dependencies

For a fresh installation:

``` cmd
npm install
```

------------------------------------------------------------------------

# 2. Important Project Files

``` text
provision-shop/
├── app/
│   ├── api/
│   │   ├── auth/
│   │   ├── backup/
│   │   ├── dashboard/
│   │   ├── expenses/
│   │   ├── inventory/
│   │   ├── products/
│   │   ├── reports/
│   │   ├── sales/
│   │   ├── settings/
│   │   └── staff/
│   ├── page.tsx
│   ├── layout.tsx
│   ├── manifest.ts
│   └── apple-icon.png
├── data/
│   └── shop.db
├── lib/
│   └── db.ts
├── public/
│   ├── icon-192.png
│   └── icon-512.png
├── backups/
├── backup-daily.bat
├── next.config.ts
├── package.json
├── package-lock.json
└── README.md
```

### Most important files

  -----------------------------------------------------------------------
  File/folder                         Purpose
  ----------------------------------- -----------------------------------
  `app/page.tsx`                      Main user interface

  `lib/db.ts`                         SQLite database initialization and
                                      migrations

  `app/api/auth/`                     Password, session, logout, and
                                      passkey authentication

  `app/api/sales/`                    Sales and receipt data

  `app/api/inventory/`                Products and stock operations

  `app/api/expenses/`                 Expenses

  `app/api/reports/`                  Reports

  `app/api/settings/`                 Shop settings and password changes

  `app/api/staff/`                    Staff management/activity

  `app/api/backup/`                   Database backup

  `data/shop.db`                      Main shop database

  `backup-daily.bat`                  Windows backup script
  -----------------------------------------------------------------------

------------------------------------------------------------------------

# 3. Technology

The application uses:

-   Next.js 16.3.5
-   React
-   TypeScript
-   Tailwind CSS
-   SQLite
-   better-sqlite3
-   SimpleWebAuthn
-   Tailscale
-   PWA manifest/icons

The current development environment uses Node.js 24.18.0 and npm 12.0.2.

------------------------------------------------------------------------

# 4. Database

The live database is:

``` text
data\shop.db
```

It stores the shop's operational information.

Important tables include:

``` text
users
products
sales
sale_items
stock_movements
expenses
sessions
settings
passkeys
```

### Database rule

**Never delete `data\shop.db` as a normal troubleshooting step.**

It contains:

-   Products
-   Stock
-   Sales history
-   Expenses
-   Users
-   Settings
-   Sessions
-   Passkey credentials
-   Stock history

The application creates/migrates required database structures from
`lib/db.ts`.

------------------------------------------------------------------------

# 5. User Roles

There are two main roles.

## Owner

The owner has access to:

-   Dashboard
-   Sales
-   Inventory
-   Expenses
-   Reports
-   Staff Activity
-   Staff management
-   Settings
-   Password management
-   Face ID setup
-   Receipt configuration
-   Low-stock configuration
-   Backup controls

## Staff

Staff use the normal shop operations such as:

-   Dashboard
-   Sales
-   Inventory
-   Expenses
-   Other operational sections allowed by the current interface

Owner-only operations are protected by server-side checks.

------------------------------------------------------------------------

# 6. Login and Sessions

Normal login uses:

``` text
Username
Password
```

The server verifies the password and creates a session.

The session uses:

``` text
shop_session
```

as an HTTP-only cookie, with the corresponding hashed session token
stored in SQLite.

The application checks session validity through:

``` text
/api/auth/me
```

Sessions have an expiration period and are also removed when they
expire.

------------------------------------------------------------------------

# 7. Face ID / Passkey Login

Face ID is intended for the iPhone.

The registration flow is:

``` text
Settings
   ↓
Enable Face ID
   ↓
WebAuthn registration options
   ↓
iPhone Face ID
   ↓
Server verification
   ↓
Passkey stored
```

Login works as:

``` text
Login screen
   ↓
Sign in with Face ID
   ↓
iPhone Face ID
   ↓
WebAuthn verification
   ↓
Normal shop session
```

The iPhone keeps the private biometric credential. The shop database
stores the credential information needed to verify it.

### Important

Use the HTTPS Tailscale address:

``` text
https://pc.tail56eaa9.ts.net
```

Do not use the HTTP IP address for Face ID:

``` text
http://YOUR-TAILSCALE-IP:3000
```

WebAuthn validates the origin, so the hostname matters.

------------------------------------------------------------------------

# 8. Tailscale and iPhone Access

The Windows computer and iPhone use the same Tailscale network.

The current HTTPS address is:

``` text
https://pc.tail56eaa9.ts.net
```

Tailscale Serve proxies the HTTPS address to the local Next.js server on
port 3000.

Check Tailscale:

``` cmd
tailscale status
```

Check Serve:

``` cmd
tailscale serve status
```

Recreate the Serve route if necessary:

``` cmd
tailscale serve --bg 3000
```

### iPhone setup

1.  Turn Tailscale on.
2.  Open Safari.
3.  Visit `https://pc.tail56eaa9.ts.net`.
4.  Sign in.
5.  Add the website to the Home Screen.
6.  Open **My Shop** from the Home Screen.

Tailscale must be connected for the iPhone to reach the private shop
server.

------------------------------------------------------------------------

# 9. Dashboard

The Dashboard is the main overview page.

It displays information such as:

-   Today's sales
-   Today's profit
-   Today's expenses
-   Transaction count
-   Low-stock products
-   Recent transactions
-   Hourly sales activity

Recent transactions initially show five records.

Low-stock records initially show five records.

Use **Show more** where available to display additional records.

------------------------------------------------------------------------

# 10. Sales

The Sales section records customer purchases.

### Normal workflow

1.  Open **Sales**.
2.  Search for a product.
3.  Add it to the cart.
4.  Set the quantity.
5.  Select the payment method.
6.  Review the total.
7.  Select **Complete Sale**.

The server verifies stock before creating the sale.

A sale cannot be completed if there is insufficient stock.

### When a sale is completed

The application:

1.  Creates the sale.
2.  Creates the sale items.
3.  Reduces product stock.
4.  Records stock movement.
5.  Records the staff member.
6.  Stores the payment method and total.

This keeps sales and stock synchronized.

------------------------------------------------------------------------

# 11. Sales History

Sales History lets the owner/staff review completed sales.

It includes:

-   Sale number
-   Date/time
-   Staff member
-   Payment method
-   Items
-   Total
-   Receipt

The list initially shows five records.

Search and payment filtering can be used to find transactions.

------------------------------------------------------------------------

# 12. Receipts

Receipts can be opened from completed sales.

A receipt can contain:

-   Shop name
-   Receipt number
-   Date/time
-   Staff member
-   Payment method
-   Products
-   Quantities
-   Unit prices
-   Line totals
-   Total
-   Receipt footer

Receipt visibility is controlled from:

``` text
Settings → Receipt information
```

The owner can enable/disable:

-   Staff
-   Payment method
-   Date/time

The receipt footer is also configurable.

------------------------------------------------------------------------

# 13. Printing Receipts

The application provides a print layout specifically for receipts.

On iPhone:

1.  Open the receipt.
2.  Select **Print Receipt**.
3.  Complete or cancel the iPhone print dialog.
4.  Return to My Shop.

The current interface is designed to avoid relying on a separate popup
window, which is important for the installed iPhone PWA.

------------------------------------------------------------------------

# 14. Inventory

Inventory controls products and stock.

Main operations:

-   Add product
-   Receive stock
-   Adjust stock
-   Search products
-   View stock
-   View stock movement history

------------------------------------------------------------------------

# 15. Adding a Product

Go to:

``` text
Inventory → Add Product
```

Enter:

-   Product name
-   Category
-   Buying price
-   Selling price
-   Initial stock
-   Low-stock information where applicable

Available categories include:

``` text
Food
Beverages
Groceries
Household
Personal Care
Other
```

------------------------------------------------------------------------

# 16. Receiving Stock

Use **Receive Stock** when products arrive.

1.  Select the product.
2.  Enter the quantity.
3.  Enter buying price if required.
4.  Enter selling price if required.
5.  Add a note if required.
6.  Confirm.

The system increases stock and creates a stock movement.

------------------------------------------------------------------------

# 17. Stock Adjustments

Stock adjustments correct the system when physical stock differs from
the recorded stock.

Examples:

-   Damaged products
-   Missing products
-   Counting corrections
-   Other stock changes

The application records the adjustment as a stock movement and prevents
negative stock.

------------------------------------------------------------------------

# 18. Low Stock

The application uses a global low-stock threshold configured from:

``` text
Settings → Low stock threshold
```

For example:

``` text
5
```

means products at or below that threshold can appear as low stock.

The dashboard and product data use this shop-wide setting.

------------------------------------------------------------------------

# 19. Expenses

The Expenses section records shop expenses.

Typical examples:

-   Transport
-   Electricity
-   Repairs
-   Supplies
-   Other expenses

An expense contains:

-   Category
-   Amount
-   Description
-   User
-   Date/time

Expenses are included in report calculations.

------------------------------------------------------------------------

# 20. Reports

Reports summarize shop performance.

Current report information includes:

-   Sales this week
-   Transactions
-   Gross profit
-   Expenses
-   Estimated net result
-   Top products
-   Payment breakdown

The figures are calculated from the live SQLite database.

------------------------------------------------------------------------

# 21. Staff Activity

Staff Activity is an owner-only monitoring area.

It records actions such as:

-   Completed a sale
-   Received stock
-   Added initial stock
-   Recorded a stock deduction
-   Other stock changes

Each activity can show:

-   Staff member
-   Action
-   Details
-   Date/time

The activity list can be refreshed.

------------------------------------------------------------------------

# 22. Staff Management

Staff management is owner-only.

The owner can:

-   Create staff accounts
-   View staff accounts
-   Activate accounts
-   Deactivate accounts
-   Monitor staff activity

When a staff account is deactivated, its active sessions are
invalidated.

The owner account is protected from ordinary staff deactivation.

------------------------------------------------------------------------

# 23. Settings

Settings are owner-only.

The Settings page controls:

### Shop name

The name used by the shop interface and receipts.

### Receipt footer

Example:

``` text
Thank you for shopping with us. Please come again.
```

### Low-stock threshold

Controls when stock is considered low.

### Receipt information

Controls whether receipts display:

-   Staff
-   Payment method
-   Date/time

------------------------------------------------------------------------

# 24. Owner Password

Go to:

``` text
Settings → Change owner password
```

Enter:

1.  Current password
2.  New password
3.  Confirm password

The current implementation requires a new password of at least six
characters and requires confirmation.

The new password must differ from the current password.

------------------------------------------------------------------------

# 25. Backup

The live database is:

``` text
data\shop.db
```

The Windows backup script is:

``` text
backup-daily.bat
```

Run:

``` cmd
backup-daily.bat
```

Backups are saved in:

``` text
backups\
```

with timestamped names similar to:

``` text
shop-backup-YYYY-MM-DD-HHMMSS.db
```

The backup script keeps the newest seven backups.

It does not replace the live database.

------------------------------------------------------------------------

# 26. Recommended Daily Workflow

### Opening

``` cmd
cd path\to\provision-shop
npm run dev
```

Confirm:

-   Server starts
-   Dashboard loads
-   Tailscale is connected
-   iPhone can access the HTTPS address if needed

### During business

Record:

-   Sales
-   Stock received
-   Stock adjustments
-   Expenses

### Monitoring

The owner can check:

-   Dashboard
-   Low stock
-   Reports
-   Staff Activity
-   Expenses

### Closing

1.  Review sales.
2.  Review expenses.
3.  Review low-stock products.
4.  Review staff activity if needed.
5.  Run:

``` cmd
backup-daily.bat
```

------------------------------------------------------------------------

# 27. Safe Updating

Before major code/database changes:

``` cmd
backup-daily.bat
```

Then stop Next.js:

``` text
Ctrl + C
```

If Next.js is displaying stale compiled code, delete only the generated
`.next` folder:

``` cmd
rmdir /s /q .next
```

Restart:

``` cmd
npm run dev
```

### Never use this process to delete:

``` text
data\shop.db
```

------------------------------------------------------------------------

# 28. Troubleshooting

## The application will not start

Run:

``` cmd
npm install
npm run dev
```

If it appears to be a stale Next.js build:

``` cmd
Ctrl + C
rmdir /s /q .next
npm run dev
```

------------------------------------------------------------------------

## `Export db doesn't exist in target module`

`lib/db.ts` exports the database as the default export.

Correct:

``` ts
import db from "@/lib/db";
```

Incorrect:

``` ts
import { db } from "@/lib/db";
```

This has previously affected authentication/passkey routes.

------------------------------------------------------------------------

## Face ID gives an origin error

Use:

``` text
https://pc.tail56eaa9.ts.net
```

Do not switch between:

``` text
localhost
YOUR-TAILSCALE-IP
pc.tail56eaa9.ts.net
```

during WebAuthn registration.

The WebAuthn origin must match the site being used.

------------------------------------------------------------------------

## Face ID registration returns 400

Check the Next.js terminal.

Expected successful requests:

``` text
POST /api/auth/passkey/register/options 200
POST /api/auth/passkey/register/verify 200
```

If verification is `400`, read the terminal's WebAuthn error before
changing anything.

Do not delete the database.

------------------------------------------------------------------------

## Face ID disappears after logout

Confirm that the latest `page.tsx` is installed and that the iPhone is
using the HTTPS Tailscale address.

The login screen remembers that the iPhone has a registered passkey and
also checks native WebAuthn support.

------------------------------------------------------------------------

## iPhone stays logged in

The application has a five-minute idle timeout with a warning period.

Because iOS can suspend a PWA, the application also stores the last
activity timestamp and checks it when the PWA resumes.

If it behaves incorrectly:

1.  Confirm the current `page.tsx` is installed.
2.  Restart the Next.js server.
3.  Refresh/reopen the PWA.
4.  Check `/api/auth/me` in the terminal.

------------------------------------------------------------------------

## iPhone cannot connect

Check:

``` cmd
tailscale status
```

and:

``` cmd
tailscale serve status
```

Confirm Tailscale is connected on both devices.

Use:

``` text
https://pc.tail56eaa9.ts.net
```

------------------------------------------------------------------------

## Receipt printing gets stuck

The current print workflow is designed for the iPhone PWA.

If an old print window appears, confirm that the newest `page.tsx` is
installed and restart Next.js.

------------------------------------------------------------------------

# 29. Clearing `.next`

The `.next` folder is generated by Next.js.

It is safe to remove when troubleshooting stale compilation:

``` cmd
rmdir /s /q .next
```

It will be recreated automatically.

This is completely different from deleting:

``` text
data\shop.db
```

Never treat those two folders/files as equivalent.

------------------------------------------------------------------------

# 30. Architecture

The application can be viewed as:

``` text
┌──────────────────────────────┐
│        User Interface        │
│      Next.js / React         │
│ Dashboard / Sales / Stock    │
│ Expenses / Reports / Staff   │
│ Settings / Receipts          │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│          API Routes          │
│ Auth / Sales / Inventory     │
│ Expenses / Reports / Staff   │
│ Settings / Backup            │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│          SQLite              │
│        data/shop.db          │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│          Backups             │
│        backups/*.db          │
└──────────────────────────────┘
```

The iPhone reaches the same application through the private Tailscale
network.

------------------------------------------------------------------------

# 31. Authentication Architecture

Password:

``` text
Username + Password
        ↓
/api/auth/login
        ↓
Password verification
        ↓
Session created
        ↓
shop_session cookie
        ↓
Authenticated app
```

Face ID:

``` text
iPhone Face ID
        ↓
WebAuthn
        ↓
Passkey verification
        ↓
Session created
        ↓
shop_session cookie
        ↓
Authenticated app
```

------------------------------------------------------------------------

# 32. Business Data Flow

A completed sale affects several records:

``` text
Sale
 ↓
sales
 ↓
sale_items
 ↓
products.stock decreases
 ↓
stock_movements records the deduction
```

Receiving stock:

``` text
Receive Stock
 ↓
products.stock increases
 ↓
stock_movements records receipt
```

Expenses:

``` text
Expense
 ↓
expenses
 ↓
Reports
```

Users:

``` text
User
 ├── Sales
 ├── Stock movements
 ├── Expenses
 └── Sessions
```

------------------------------------------------------------------------

# 33. Important Security Controls

The system includes:

-   Password hashing
-   HTTP-only session cookies
-   Session expiration
-   Active/inactive accounts
-   Owner-only settings
-   Owner-only staff management
-   Owner-only backup access
-   WebAuthn/passkey authentication
-   Server-side authentication checks
-   Stock validation before sales
-   Negative-stock prevention
-   Private Tailscale networking

Do not expose the development server publicly without a deliberate
production security configuration.

------------------------------------------------------------------------

# 34. Production Note

The current setup is primarily a local shop deployment.

A future production deployment should consider:

-   Production Next.js build
-   Strong environment configuration
-   HTTPS
-   Secure cookies
-   Process management
-   Monitoring
-   Formal backup/recovery
-   Access restrictions
-   Reliable hardware
-   Database recovery procedures

The current Tailscale setup keeps the shop application private instead
of exposing it publicly.

------------------------------------------------------------------------

# 35. Emergency Recovery

If the application suddenly fails:

1.  Stop Next.js with `Ctrl + C`.
2.  Do **not** delete `data\shop.db`.
3.  Read the terminal error.
4.  If it is a stale Next.js compilation issue, delete `.next`.
5.  Restart with `npm run dev`.
6.  Test login.
7.  Test the affected section.
8.  If database data is damaged, stop and restore a known-good backup
    rather than creating a new database.

------------------------------------------------------------------------

# 36. Daily Operator Checklist

-   [ ] Start Next.js
-   [ ] Confirm the dashboard loads
-   [ ] Confirm Tailscale if using iPhone
-   [ ] Record sales
-   [ ] Receive new stock
-   [ ] Record stock corrections
-   [ ] Record expenses
-   [ ] Monitor low stock
-   [ ] Review reports
-   [ ] Review staff activity
-   [ ] Print receipts when required
-   [ ] Back up the database

------------------------------------------------------------------------

# 37. Final Rule

The most important maintenance rule is:

> **Back up the database before major changes, and never delete
> `data/shop.db` as a normal troubleshooting step.**

The application code can be repaired or replaced. The shop's historical
business data must be preserved.
