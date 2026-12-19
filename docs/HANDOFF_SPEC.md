# MY SHOP - AI AGENT HANDOFF SPECIFICATION

## 1. PURPOSE OF THIS DOCUMENT

This document is the handoff specification for the **My Shop** project, a local provision-shop management system built for a small retail shop.

The purpose of this document is to allow another AI coding agent to understand the project, its architecture, existing functionality, constraints, known issues, deployment model, security model, and development preferences without requiring the user to explain the project from the beginning.

**The attached project files and the actual filesystem are authoritative for the current implementation.** This document describes the intended architecture and known history. If this document conflicts with the active source code, inspect the active source code and treat it as authoritative.

Do not assume historical copies of files are active.

---

# 2. PROJECT IDENTITY

Project name:

**My Shop**

Purpose:

A practical point-of-sale and shop-management application for a small provision shop.

Primary use:

- Selling products
- Managing inventory
- Recording expenses
- Viewing reports
- Managing staff
- Maintaining activity/history
- Owner controls
- Backup
- Mobile/PWA access
- Biometric authentication on supported phones
- Excel-based product import

The system is designed first for a real small shop and should remain simple enough for daily use by non-technical shop staff.

The project is currently being developed on Windows and accessed from:

- Windows PC
- iPhone
- Tailscale private network
- Installed iPhone Home Screen PWA

---

# 3. VERY IMPORTANT DEVELOPMENT RULES

## Rule 1: NEVER DELETE THE DATABASE

The live database is:

```text
data/shop.db
```

**Never delete it.**

Do not recreate it from scratch.

Do not reset it.

Do not replace it with an empty database.

Do not run destructive database initialization.

If a schema change is necessary, use a safe migration that preserves all existing data.

Before making database-related changes, recommend creating a backup.

---

## Rule 2: DO NOT BLINDLY REPLACE THE ENTIRE PROJECT

The project has been developed incrementally and contains historical files.

A future AI must:

1. Inspect the active file.
2. Understand its current behavior.
3. Make the smallest safe change.
4. Preserve working functionality.
5. Test or ask the user to test.
6. Only then move to the next change.

The user strongly prefers working **one file at a time** when practical.

---

## Rule 3: DO NOT TRUST HISTORICAL FILE NAMES

The project contains historical copies such as:

```text
page(20260920-...).tsx
route(4).ts
route(8).ts
route(10).ts
```

These may be useful for recovering previous working implementations but are NOT necessarily active.

The actual project path is authoritative.

Example:

```text
app/api/sales/route.ts
```

is the active route.

A file named:

```text
sales_route_updated.ts
```

is only a historical/reference file unless the user explicitly installed it.

---

## Rule 4: DO NOT CHANGE BACKEND LOGIC DURING UI POLISH UNLESS NECESSARY

The user has already confirmed that many core features work.

When making UI improvements:

- preserve APIs
- preserve database behavior
- preserve authentication
- preserve sales calculations
- preserve inventory calculations
- preserve receipt behavior
- preserve PWA behavior
- preserve passkeys

Avoid unnecessary rewrites of the large `app/page.tsx`.

---

# 4. TECHNOLOGY STACK

Frontend:

- Next.js
- React
- TypeScript
- Tailwind CSS

Backend:

- Next.js App Router API routes
- TypeScript

Database:

- SQLite
- `better-sqlite3`

Authentication:

- Username/password
- HTTP-only session cookie
- WebAuthn/passkeys for biometric authentication

Excel:

- `xlsx`

PWA:

- Web App Manifest
- Home Screen installation
- iPhone support
- Tailscale private network

Networking:

- Tailscale

Development machine:

Windows

Known environment:

```text
Node.js v24.18.0
npm 12.0.2
Next.js 16.3.5
```

The exact installed dependency versions in the project package files should be treated as authoritative if they differ from this document.

---

# 5. PROJECT LOCATION

Current Windows development project:

```text
path\to\provision-shop
```

Important directories include:

```text
app/
app/api/
lib/
data/
public/
```

Database:

```text
data/shop.db
```

---

# 6. CURRENT DEVELOPMENT SERVER

The application is normally started with:

```cmd
npm run dev
```

Typical URLs:

```text
http://localhost:3000
```

Network:

```text
http://YOUR-TAILSCALE-IP:3000
```

The PC has Tailscale IP:

```text
YOUR-TAILSCALE-IP
```

Tailscale hostname:

```text
pc.tail56eaa9.ts.net
```

The project uses Tailscale Serve for HTTPS:

```text
https://pc.tail56eaa9.ts.net
```

The Tailscale network is private.

Do not configure public internet exposure unless explicitly requested.

---

# 7. TAILSCALE / MOBILE DEPLOYMENT

The application is used from an iPhone over Tailscale.

The Windows PC runs the Next.js application.

Tailscale Serve is configured approximately as:

```text
https://pc.tail56eaa9.ts.net
    |
    └── / proxy http://127.0.0.1:3000
```

The iPhone is also logged into the same Tailscale network.

The installed iPhone app is the My Shop PWA.

Important:

- Tailscale must be ON on the iPhone.
- The direct IP works:
  `http://YOUR-TAILSCALE-IP:3000`
- The HTTPS Tailscale hostname is important for WebAuthn/passkeys.
- Do not assume HTTP IP access and HTTPS hostname access behave identically.

---

# 8. PWA

The project is installable on iPhone as:

```text
My Shop
```

Relevant files include:

```text
app/manifest.ts
public/icon-192.png
public/icon-512.png
app/apple-icon.png
```

The app uses the Home Screen web-app/PWA mode on iPhone.

Important PWA caveat:

Receipt printing behaves differently in:

1. Safari
2. Installed Home Screen My Shop PWA

The user confirmed that receipt printing works in Safari but has historically had issues inside the standalone iPhone PWA.

Do not casually replace the receipt-printing implementation.

Any receipt-printing changes must be tested specifically in:

- Windows Chrome
- iPhone Safari
- installed iPhone My Shop PWA

---

# 9. NEXT.JS CONFIGURATION

The project uses an allowed development origin for the Tailscale IP.

Known configuration:

```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["YOUR-TAILSCALE-IP"],
};

export default nextConfig;
```

Do not remove this without understanding why it exists.

---

# 10. DATABASE ARCHITECTURE

The database is SQLite.

Primary file:

```text
data/shop.db
```

Core tables include:

```text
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

The exact active schema in `lib/db.ts` is authoritative.

---

# 11. USERS TABLE

Conceptually:

```text
users
----
id
name
role
username
password_hash
created_at
active
```

Roles currently include:

```text
owner
staff
```

Owner has elevated access.

Staff has normal shop-operational access.

---

# 12. DEFAULT / EXISTING USERS

The project historically contains:

```text
Ferka
username: ferka
password: (set on first run)
role: staff
```

and:

```text
Owner
username: owner
password: (set on first run)
role: owner
```

Do not assume these credentials should remain unchanged in production.

Do not display or expose passwords in UI unnecessarily.

Do not hard-code new credentials into frontend code.

---

# 13. PASSWORD STORAGE

Passwords are hashed using Node crypto/scrypt.

The database stores a salted password hash.

Do not convert passwords to plaintext storage.

Do not log passwords.

Do not put passwords in localStorage.

---

# 14. SESSION AUTHENTICATION

Login uses:

```text
POST /api/auth/login
```

The login flow:

1. User submits username/password.
2. Server finds user.
3. Password hash is verified.
4. Random session token is generated.
5. Token is SHA-256 hashed.
6. Hash is stored in `sessions`.
7. Raw token is stored in HTTP-only cookie:

```text
shop_session
```

Session duration is approximately 7 days.

Authentication is server-side.

Do not trust:

```text
userId
role
isOwner
```

sent by the browser for authorization.

The server must derive authorization from the authenticated session.

---

# 15. AUTH ROUTES

Known authentication routes:

```text
/api/auth/login
/api/auth/logout
/api/auth/me
```

Passkey routes:

```text
/api/auth/passkey/register/options
/api/auth/passkey/register/verify
/api/auth/passkey/login/options
/api/auth/passkey/login/verify
```

Inspect the actual project tree before adding new routes.

---

# 16. PASSKEY / FACE ID

The project supports WebAuthn/passkeys.

The purpose is primarily biometric authentication on supported phones.

On iPhone:

```text
Face ID
   ↓
WebAuthn / Passkey
   ↓
Server verification
```

The private credential remains on the device.

The server stores the public credential information.

The project uses:

```text
@simplewebauthn/server
```

and client-side WebAuthn functionality.

Important import rule:

The database module exports the database as the default export:

```ts
export default db;
```

Therefore use:

```ts
import db from "@/lib/db";
```

NOT:

```ts
import { db } from "@/lib/db";
```

unless the database module is deliberately changed.

This exact mistake previously caused:

```text
Export db doesn't exist in target module
Did you mean to import default?
```

---

# 17. PASSKEY DATABASE

A `passkeys` table exists conceptually as:

```text
passkeys
--------
id
user_id
credential_id
public_key
counter
transports
device_name
created_at
```

Passkeys belong to users.

The project supports enabling biometric login from Settings.

---

# 18. OWNER CONTROLS

Owner access is enforced on the server for owner-only functions.

Examples:

- Staff management
- Owner settings
- Certain destructive controls
- Clear logs

The frontend may hide owner-only controls from staff, but that is NOT the security boundary.

The API must independently verify:

```text
authenticated session
+
active user
+
owner role
```

before performing owner-only operations.

---

# 19. STAFF MANAGEMENT

Staff management is owner-only.

The owner can:

- view staff
- add staff
- activate staff
- deactivate staff
- view staff activity

When a staff account is deactivated, active sessions for that account should be invalidated.

Do not allow the owner account to be accidentally deactivated.

There is no need to add an "Edit Employee" feature unless explicitly requested.

---

# 20. SALES / POS

The main sales interface is a POS-style interface.

Core functionality:

- Search products
- Filter by category
- Display available stock
- Add products to cart
- Increase quantity
- Decrease quantity
- Remove item
- Select payment method
- Complete sale
- Update inventory
- Create stock movement
- Show success/error
- Refresh product inventory

Payment methods:

```text
Cash
MoMo
Credit
```

---

# 21. SALES DATABASE FLOW

When a sale is completed:

1. Validate products.
2. Validate quantity.
3. Verify enough stock.
4. Calculate total from database selling prices.
5. Insert into `sales`.
6. Insert corresponding `sale_items`.
7. Reduce product stock.
8. Insert `SALE` stock movements.
9. Return the created sale.

The operation is wrapped in a SQLite transaction.

If something fails, the transaction should roll back.

Do not calculate authoritative prices from browser-provided prices.

---

# 22. SALES API

Active route:

```text
app/api/sales/route.ts
```

The current working implementation was recently repaired after a syntax corruption.

Important:

The correct stock movement implementation is conceptually:

```ts
const insertStockMovement = db.prepare(`
  INSERT INTO stock_movements (
    product_id,
    user_id,
    type,
    quantity,
    reference_id,
    note
  )
  VALUES (?, ?, ?, ?, ?, ?)
`);
```

Then:

```ts
insertStockMovement.run(
  product.id,
  userId,
  "SALE",
  -product.quantity,
  saleId,
  `Stock reduced by sale #${saleId}`
);
```

Do not accidentally leave raw SQL directly in TypeScript.

---

# 23. SALES NUMBER / TRACKING

The project has a requested business requirement:

Sales tracking should ideally begin from:

```text
#1
```

each day.

This is a business-facing daily sale number and should not necessarily replace the database primary key.

Important distinction:

```text
sales.id
```

can remain a globally unique database identifier.

A separate daily sale number can be calculated or stored.

If implementing daily numbering, use a robust approach that prevents duplicate numbers under concurrent requests.

Do not simply reset the SQLite primary key every day.

Do not delete sales merely to restart numbering.

---

# 24. SALES HISTORY

Sales history displays:

- sale number
- staff
- payment method
- total
- item count
- date/time
- sale details
- receipt

The UI initially displays approximately five records.

A:

```text
Show more
```

control reveals additional records.

Search/filtering should continue to work against the available dataset.

---

# 25. RECEIPTS

Receipt functionality exists.

Receipt data comes from a dedicated API route.

Receipt includes information such as:

- shop name
- sale number
- date/time
- staff
- payment method
- products
- quantities
- prices
- total

The project has historically experienced iPhone PWA printing problems.

Do not rewrite printing without testing all target environments.

---

# 26. INVENTORY

Inventory functionality includes:

- Add product
- Receive stock
- Adjust stock
- Search products
- Category
- Buying price
- Selling price
- Stock quantity
- Stock value
- Stock status
- Stock movement history
- Excel import

---

# 27. INVENTORY STOCK RULES

Products have:

```text
buying_price
selling_price
stock
```

Stock should never become negative.

Receiving stock increases stock.

Sales decrease stock.

Adjustments can increase or decrease stock.

Stock changes should create appropriate `stock_movements` entries.

---

# 28. LOW STOCK

The intended final design uses a global setting:

```text
settings.low_stock_threshold
```

The product API derives the effective low-stock threshold from settings.

Do not accidentally reintroduce conflicting per-product thresholds as the main UI behavior.

The UI may expose:

```text
Low Stock
Good
```

based on the effective threshold.

---

# 29. STOCK MOVEMENTS

Stock movement types include:

```text
INITIAL_STOCK
RECEIVED
SALE
ADJUSTMENT_IN
ADJUSTMENT_OUT
```

Movement history can include:

- product
- staff
- movement type
- quantity
- reference
- note
- timestamp

---

# 30. EXCEL IMPORT

The shop currently keeps product information in Excel.

The application is intended to support importing that spreadsheet directly into Inventory.

Excel dependency:

```text
xlsx
```

The import format is:

```text
Product Name
Category
Buying Price (GH₵)
Selling Price (GH₵)
Current Stock
```

The template generated for the project is:

```text
My_Shop_Excel_Import_Template.xlsx
```

It contains:

```text
Products
How To Use
```

---

# 31. EXCEL IMPORT BEHAVIOR

Import should:

- read the first worksheet
- validate headers
- validate product name
- validate category
- validate buying price
- validate selling price
- validate stock
- reject invalid numeric values
- reject negative stock
- reject duplicate product names within the import
- add new products
- update existing products
- reconcile stock
- record stock movements
- preserve existing data

Existing product matching is based on normalized/case-insensitive product name.

For an existing product, the Excel `Current Stock` is treated as the desired current stock.

If stock differs, record an adjustment movement.

---

# 32. EXCEL IMPORT SAFETY

Do not allow arbitrary spreadsheets to execute code.

Only parse spreadsheet cell values.

Maximum upload size should remain bounded.

The current implementation uses approximately:

```text
10 MB
```

as a maximum Excel file size.

The import must not delete all existing products.

The import should be transactional.

If validation fails, avoid partially importing the spreadsheet.

---

# 33. IMPORTANT EXCEL TEMPLATE CAVEAT

The parser should not interpret instruction text as a product row.

The best template design is:

```text
Products
  headers
  example product rows only

How To Use
  all instructions
```

If instruction text exists inside the Products sheet, either remove it or explicitly make the parser ignore known instruction rows.

Do not silently import instruction text as products.

---

# 34. EXPENSES

Expenses are supported.

An expense contains:

```text
category
amount
description
user
created_at
```

The current user is derived securely from the session.

Expense functionality includes:

- Record expense
- View expenses
- Search/filter
- Summary
- Refresh
- History
- Show more

The UI initially shows approximately five records.

---

# 35. REPORTS

Reports are generated from live SQLite data.

Reports currently include:

- Sales this week
- Transactions
- Gross profit
- Expenses
- Estimated net
- Top-selling products
- Payment breakdown

The report period is based on local time.

The backend should be treated as the source of truth for calculations.

Do not duplicate financial calculations unnecessarily in the frontend.

---

# 36. DASHBOARD

Dashboard includes:

- Sales today
- Low stock
- Recent transactions
- Business summary
- Other KPI cards

The dashboard has already received UI polishing.

The user considered the dashboard UI good.

Avoid unnecessary redesign unless requested.

---

# 37. UI DESIGN

The application has been progressively polished toward a modern glass-style retail dashboard.

General style:

- Professional
- Clean
- Modern
- Light
- Glass panels
- Soft borders
- Subtle shadows
- Good whitespace
- Strong typography
- Mobile-friendly
- Responsive

The user specifically wanted:

- professional UI
- advanced appearance
- good font sizing
- light/dark mode
- good mobile layout
- iPhone-friendly controls
- no unnecessary visual clutter

---

# 38. UI ICON RULE

Earlier requests included removing decorative emojis/icons from certain navigation items.

Do not automatically reintroduce:

- lock emoji
- key emoji
- settings emoji

The top branding should use a shop-style visual rather than an unrelated club-style symbol.

Keep UI iconography consistent and professional.

---

# 39. MOBILE UI

The project has received extensive iPhone/PWA polishing.

Important considerations:

- Safe-area padding
- Larger touch targets
- No accidental horizontal overflow
- Mobile sidebar
- Backdrop blur
- Bottom-sheet style modals
- iOS input sizing
- Avoid Safari input zoom
- Touch-friendly controls
- Responsive cards instead of wide tables
- Good scrolling

Do not undo these changes.

---

# 40. SETTINGS

Settings include shop-level configuration.

Known settings include:

```text
shop_name
receipt_footer
low_stock_threshold
receipt_show_staff
receipt_show_payment
receipt_show_datetime
updated_at
```

Owner settings should be protected.

---

# 41. OWNER PROFILE PICTURE

A requested feature is an owner profile picture that appears in the owner/admin identity area before the Sign Out button.

If implementing or improving this:

- only owner should manage it
- validate uploaded file type
- validate file size
- avoid executable file uploads
- store safely
- display safely
- provide a fallback avatar
- do not expose unnecessary filesystem paths

Inspect the current implementation before changing it because this feature may already exist.

---

# 42. CLEAR LOGS

The owner requested the ability to clear logs from pages containing histories.

Affected areas include:

- Sales history
- Expense history
- Stock movement history
- Staff activity / all activity

Staff must not be able to clear logs.

The UI uses a:

```text
Clear Logs
```

button.

---

# 43. CLEAR LOGS VERIFICATION

Clear Logs is a destructive operation and requires owner verification.

Required behavior:

### PC

```text
Owner clicks Clear Logs
        ↓
Owner password verification
        ↓
Correct password
        ↓
Logs cleared
```

Wrong password must:

```text
reject request
+
leave logs untouched
```

### iPhone

```text
Owner clicks Clear Logs
        ↓
Face ID / WebAuthn
        ↓
Successful authentication
        ↓
Logs cleared
```

The user has already successfully tested:

- PC password verification
- incorrect password rejection
- correct password clearing logs
- iPhone Face ID verification
- successful clearing from the iPhone PWA

---

# 44. CLEAR LOGS SECURITY HARDENING

This area is important for future development.

The frontend verification is NOT enough.

The API endpoint must independently enforce:

```text
valid logged-in session
+
owner role
+
recent successful step-up verification
```

Do not trust a browser field such as:

```json
{
  "verified": true
}
```

Do not trust:

```text
userId
role
isOwner
```

from the browser.

A robust future implementation should use:

- server-side password verification for PC
- server-side WebAuthn verification for Face ID
- short-lived verification state
- HTTP-only cookie/token
- server-side validation
- one-time or short-lived destructive-action authorization
- purpose binding to log clearing
- user binding
- expiration
- replay protection

A possible architecture is a server-side verification token table containing:

```text
token_hash
user_id
purpose
expires_at
created_at
used_at
```

The clear endpoint then consumes the verification.

Do not implement this blindly. First inspect the current clear-log route and current passkey routes.

---

# 45. BACKUP

Owner-only backup functionality exists.

The backup API creates a SQLite backup without modifying the live database.

Typical downloaded filename:

```text
my-shop-backup-YYYY-MM-DD-HHMMSS.db
```

There is also a Windows batch backup mechanism:

```text
backup-daily.bat
```

It copies:

```text
data\shop.db
```

to:

```text
backups\
```

and keeps approximately seven newest backups.

The live database remains untouched.

---

# 46. BACKUP RULE

Before major schema or destructive changes:

```cmd
cd path\to\provision-shop
copy data\shop.db data\shop-before-change.db
```

Never tell the user to delete `shop.db`.

---

# 47. DATABASE MIGRATIONS

The project has already migrated the settings table from an older key/value style to a structured table.

The migration preserved old information and renamed the legacy table when necessary.

The current structured settings table is conceptually:

```text
settings
--------
id
shop_name
receipt_footer
low_stock_threshold
receipt_show_staff
receipt_show_payment
receipt_show_datetime
updated_at
```

Any future migration must be backward-safe.

---

# 48. IDLE LOGOUT

The application includes idle-session behavior.

Do not remove it when modifying the main page.

Authentication/session behavior is security-sensitive.

---

# 49. CURRENT PAGE ARCHITECTURE

`app/page.tsx` is large.

It contains or coordinates:

- Login UI
- Dashboard
- Sales/POS
- Sales History
- Inventory
- Stock Movement History
- Expenses
- Reports
- Staff
- Settings
- Receipt UI
- Authentication
- PWA-related behavior
- owner controls

Because this file is large, avoid rewriting the entire file for a small change.

Prefer targeted edits.

---

# 50. SHOW MORE BEHAVIOR

The application generally shows five records/items initially.

Examples:

- Staff activity
- Expenses
- Dashboard recent transactions
- Inventory
- Sales product list
- Sales history
- Stock movement history

The user explicitly preferred:

```text
5 visible
+
Show more
```

rather than ten.

Do not casually change this back to ten.

Search/filter should still operate on the full available dataset where applicable.

---

# 51. SECURITY PRINCIPLES

Always follow these principles:

### Server authorization

Never rely only on UI hiding.

### Session-derived identity

The server should determine the current user from:

```text
shop_session
```

### Passwords

Never log or store plaintext.

### Passkeys

Use WebAuthn server verification.

### Destructive actions

Require server-side authorization and step-up verification.

### Database

Use parameterized SQL.

### File uploads

Validate size/type/content.

### Excel

Treat uploaded files as untrusted data.

### Error messages

Do not expose sensitive internals to users.

### Cookies

Authentication cookies should be HTTP-only.

Use secure cookies when appropriate for production HTTPS.

---

# 52. COMMON FAILURE: WRONG DB IMPORT

Known bad:

```ts
import { db } from "@/lib/db";
```

Known correct:

```ts
import db from "@/lib/db";
```

The database module currently exports default.

---

# 53. COMMON FAILURE: CORRUPTED FILE MERGES

This project has previously suffered from accidental file concatenation.

Example:

```text
const cookieStore = await cookiimport { cookies } from "next/headers";
```

This causes syntax errors.

Another example:

```text
INSERT INTO stock_movements (
```

being left directly in TypeScript without:

```ts
db.prepare(`...`)
```

When replacing a file, ensure the entire file is clean and not accidentally concatenated with another file.

---

# 54. COMMON FAILURE: DUPLICATE IMPORTS

A previous staff route became corrupted with duplicate:

```text
GET
NextResponse
SESSION_COOKIE
crypto
db
dynamic
hashSessionToken
```

If a route reports duplicate declarations, inspect the entire file for accidental duplicated sections.

Prefer replacing the file with one clean implementation rather than trying to patch dozens of duplicate lines.

---

# 55. COMMON FAILURE: NEXT.JS CACHE

If the source file has definitely been replaced but Next.js appears to compile old code:

Stop the server:

```text
Ctrl + C
```

Then:

```cmd
rmdir /s /q .next
npm run dev
```

It is safe to delete:

```text
.next
```

It is NOT safe to delete:

```text
data\shop.db
```

---

# 56. TESTING WORKFLOW

For any backend change:

1. Back up database if data/schema is involved.
2. Change one file.
3. Start dev server.
4. Watch terminal.
5. Look for compile errors.
6. Open application.
7. Test affected feature.
8. Test a failure case.
9. Test permissions.
10. Only then continue.

For destructive functionality:

Test both:

```text
authorized
```

and:

```text
unauthorized
```

---

# 57. TEST MATRIX

## Login

Test:

- correct password
- incorrect password
- inactive user
- logout
- session expiration

## Staff

Test:

- owner can manage
- staff cannot manage
- deactivated staff loses access

## Sales

Test:

- valid sale
- insufficient stock
- invalid product
- invalid payment
- stock deduction
- stock movement
- sale history
- receipt

## Inventory

Test:

- add product
- receive stock
- adjust stock up
- adjust stock down
- prevent negative stock
- stock history

## Excel

Test:

- valid workbook
- invalid headers
- invalid price
- invalid stock
- duplicate products
- existing product update
- stock reconciliation
- rollback on error

## Expenses

Test:

- valid expense
- invalid amount
- history
- owner/staff permissions

## Reports

Test:

- sales
- profit
- expenses
- net
- payment breakdown
- top products

## Clear Logs

Test:

- staff cannot clear
- owner without verification cannot clear
- wrong password fails
- correct password succeeds
- Face ID succeeds
- expired verification fails
- repeated token cannot be reused

---

# 58. RECEIPT PRINT TEST MATRIX

Test separately:

### Windows Chrome

```text
Sale
→ Receipt
→ Print
```

### iPhone Safari

```text
Sale
→ Receipt
→ Print
→ iOS print
```

### iPhone Home Screen PWA

```text
Sale
→ Receipt
→ Print
→ iOS print
→ return to My Shop
```

The PWA path has historically been the difficult one.

---

# 59. UI DEVELOPMENT STYLE

The user prefers:

- polished
- modern
- professional
- clean
- not overdesigned
- practical
- mobile-first where appropriate
- glass panels
- consistent spacing
- clear hierarchy
- subtle transitions
- accessible controls

Avoid:

- excessive gradients
- excessive animation
- emoji-heavy UI
- unnecessary redesign
- clutter
- giant text
- overly decorative dashboards

---

# 60. USER'S DEVELOPMENT PREFERENCE

The user prefers direct practical instructions.

When providing code changes:

- explain what file is changing
- provide a complete replacement file when feasible
- avoid ambiguous snippets when a full file is safer
- clearly state exact Windows path
- say what to back up
- say what NOT to touch
- give exact restart/test commands

The user often prefers to install/test one change before moving on.

---

# 61. PROJECT GOAL

The system should ultimately behave like a reliable small-shop management system rather than a demo.

Priority order:

1. Data safety
2. Correct sales/inventory accounting
3. Authentication/security
4. Owner controls
5. Reliable mobile access
6. Simple staff workflow
7. Useful reports
8. Clean UI
9. Additional convenience features

Do not sacrifice data integrity for visual improvements.

---

# 62. ARCHITECTURAL PRINCIPLE

Keep responsibilities separated:

Frontend:

```text
UI
interaction
display
client validation
```

Backend:

```text
authorization
validation
business rules
database operations
security
```

Database:

```text
persistent state
transactions
relationships
history
```

Do not move authoritative business logic into the browser simply because it is convenient.

---

# 63. FUTURE IMPROVEMENTS

Potential future work includes:

- stronger server-side Clear Logs verification
- daily human-facing sale numbers
- Excel import improvements
- owner profile image improvements
- more robust backup scheduling
- receipt/PWA printing improvements
- more detailed reporting
- audit logging
- better database migration framework
- production deployment
- automated tests
- better error monitoring
- role/permission abstraction
- improved offline behavior if required

Do not implement all future ideas at once.

---

# 64. WHAT THE NEXT AI SHOULD DO FIRST

When given the project and this document, the next AI should NOT immediately rewrite anything.

First:

1. Inspect `package.json`.
2. Inspect the actual `app/` tree.
3. Inspect `lib/db.ts`.
4. Inspect active API routes.
5. Inspect active `app/page.tsx`.
6. Inspect `data/shop.db` only if needed and safely.
7. Identify which features are already working.
8. Run/build the project if possible.
9. Compare actual code against this handoff.
10. Ask only necessary questions.

If the user asks for a specific improvement, inspect the relevant active file first.

---

# 65. CURRENT KNOWN WORKING STATE

At the time of this handoff:

- Next.js development server starts.
- Main application loads.
- Authentication exists.
- Owner/staff roles exist.
- Staff management works.
- Dashboard works.
- POS works.
- Sales API was recently repaired and is currently compiling.
- Inventory works.
- Expenses work.
- Reports work.
- Staff activity works.
- Settings work.
- PWA works.
- Tailscale mobile access works.
- Face ID/passkey functionality works.
- Clear Logs PC password verification works.
- Clear Logs iPhone Face ID verification works.
- Backup works.
- Excel import functionality has been developed/installed.
- The project should be treated as a working system that requires careful incremental improvement, not a blank starter project.

---

# 66. LAST KNOWN SALES API REPAIR

The latest issue was:

```text
app/api/sales/route.ts:203:14
Error: Expected ';', '}' or <eof>
```

The cause was corrupted source around:

```text
INSERT INTO stock_movements
```

The route was repaired using the correct prepared statement implementation.

The user subsequently confirmed:

```text
working now
```

Therefore do not reintroduce the broken implementation.

---

# 67. DATA SAFETY CHECKLIST BEFORE CHANGES

Before modifying:

```text
lib/db.ts
```

or any database-writing route:

1. Make a backup.

Example:

```cmd
cd path\to\provision-shop
copy data\shop.db data\shop-before-change.db
```

Then modify code.

Never use:

```cmd
del data\shop.db
```

Never tell the user to do so.

---

# 68. FILE REPLACEMENT CHECKLIST

If giving a replacement file:

1. State exact original path.
2. Tell user to make a backup/copy if important.
3. Provide complete file.
4. Explain whether the database is untouched.
5. Tell user exactly where to put it.
6. Warn against double extensions such as:

```text
route.ts.ts
```

7. Restart:

```cmd
npm run dev
```

8. Ask for terminal output if an error occurs.

---

# 69. DO NOT CLAIM FEATURES WITHOUT VERIFYING THE ACTIVE CODE

Because historical files exist, another AI must not say:

> "The project already has X"

solely because a historical file contains X.

Instead:

- inspect active source
- inspect active API
- test if possible

This is particularly important for:

- owner profile picture
- Excel import
- daily sale numbering
- Clear Logs server verification
- settings
- passkeys

---

# 70. SAFE CHANGE STRATEGY

For a new feature:

```text
Understand requirement
        ↓
Find active file
        ↓
Inspect dependencies
        ↓
Back up if data is affected
        ↓
Make smallest change
        ↓
Compile
        ↓
Test feature
        ↓
Test failure/security path
        ↓
Confirm
        ↓
Next feature
```

Do not combine five unrelated changes into one giant replacement.

---

# 71. HANDOFF INSTRUCTION TO THE NEXT AI

You are taking over an existing working project called **My Shop**.

Treat the project as a real shop-management application with real persistent data.

The most important requirement is:

**Preserve existing functionality and data.**

Before changing anything:

- inspect the active implementation
- understand the existing architecture
- distinguish historical files from active files
- never delete `data/shop.db`
- do not assume old source files are current
- do not rewrite large files unnecessarily
- test incrementally

The user values practical, professional improvements and prefers exact, safe instructions.

When a request is ambiguous, ask the smallest question necessary.

When a request is clear, proceed without unnecessary explanation.

When fixing an error, identify the exact cause and change only what is needed.

When implementing security-sensitive features, enforce the rule on the server, not only in the frontend.

When modifying database behavior, protect existing data and use transactions where appropriate.

---

# 72. QUICK PROJECT MAP

```text
provision-shop/
│
├── app/
│   ├── api/
│   │   ├── auth/
│   │   │   ├── login/
│   │   │   ├── logout/
│   │   │   ├── me/
│   │   │   └── passkey/
│   │   ├── dashboard/
│   │   ├── expenses/
│   │   ├── inventory/
│   │   ├── products/
│   │   ├── reports/
│   │   ├── sales/
│   │   ├── staff/
│   │   └── settings/
│   │
│   ├── page.tsx
│   ├── layout.tsx
│   └── manifest.ts
│
├── data/
│   └── shop.db
│
├── lib/
│   └── db.ts
│
├── public/
│   ├── icon-192.png
│   └── icon-512.png
│
├── backups/
│
├── backup-daily.bat
├── next.config.ts
├── package.json
└── ...
```

The exact tree may contain additional routes/files. Inspect it rather than assuming this map is exhaustive.

---

# 73. FINAL PRINCIPLE

The project is already functional.

The correct mindset for future development is:

```text
preserve → inspect → improve → test → preserve
```

not:

```text
rewrite everything
```

The database is valuable.

The working application is valuable.

Historical files are references only.

The active source code is the final authority.


---

# 74. CHANGES MADE ON 24-25 SEPTEMBER 2026 (SECURITY AUDIT AND REDESIGN)

This section overrides older statements in this document where they differ.

## 74.1 Security

- Every API route now checks the logged-in session on the server. `/api/sales` and `/api/inventory` ignore any `userId` sent by the browser; the staff member is always the logged-in user.
- `/api/dashboard` and `/api/products` require a login.
- Shared helpers live in `lib/action-verification.ts` (`getSessionUser`, `isOwner`, `verifyUserPassword`, one-time action passes).
- Clear Logs is enforced on the server. The owner must first get a one-time `clear_logs` pass from `/api/auth/verify-action/password` (PC) or `/api/auth/verify-action/passkey` (Face ID). The pass is stored hashed in the `action_verifications` table, lasts 5 minutes, works once, and is used up inside the same transaction as the delete.
- Login attempt limits (`lib/rate-limit.ts`, in memory): after 5 wrong passwords for a username the account is locked for 1 minute, then 2, 4, 8 up to 15 minutes. Also applied to the owner verification and password change routes.
- Login: usernames are case-insensitive, unknown usernames take the same time as wrong passwords, and errors are returned as both `error` and `message`.
- Only the owner can change prices (Receive stock refuses price changes from staff) and only the owner can import from Excel. Owner price changes are written into the stock movement note, for example `Selling price GH₵30.00 → GH₵32.00`.
- Input limits: prices up to GH₵1,000,000; stock and quantities are whole numbers (receive and adjust up to 100,000 at a time); product names up to 100 characters; expense amounts up to GH₵1,000,000.
- Security headers are set in `next.config.ts` (no framing, nosniff, referrer policy, permissions policy, no caching of `/api/*`). `poweredByHeader` is off.
- Internal error messages are no longer sent to the browser.
- The Face ID sign-in options route no longer deletes other people's pending sign-ins.
- `/api/auth/me` signs out deactivated accounts.

## 74.2 Fixes

- `app/api/settings/password/route.ts` was an accidental copy of the settings route. It is now a real `POST` password change for the logged-in user. It signs out every other device.
- Owner can reset a worker's password from Staff Management (`PATCH /api/staff` with `action: "reset-password"`).
- Receipts use the saved shop name, footer and show staff/payment/date settings. Printed receipts previously left those lines out.
- Sale numbers: the daily number (`#3`, resets each day) is shown everywhere; the permanent reference is shown as `S-16` (the database id). Sales History search accepts `S-16`.
- Excel import understands the template headers `Buying Price (GH₵)`, `Selling Price (GH₵)` and `Current Stock` (these previously imported as 0). Blank prices or stock are refused with the row number. Duplicate names in one file are refused. One bad row means nothing is saved.
- Expenses list shows who recorded each expense (was always "Unknown").
- The current page is kept in the address (`#inventory` etc.), so reloads return to the same page.
- `scripts/backup-db.cjs` makes WAL-safe, verified, single-file backups; `backup-daily.bat` calls it.

## 74.3 Interface

- Design: warm neutral surfaces (Tailwind `stone`), one green accent (`emerald-700`), solid cards with thin borders. The old glass/blur effects and background blobs were removed.
- Fonts are stored in `app/fonts` and loaded with `next/font/local`, so building and starting do not need internet.
- Icons are inline SVGs (the `Icon` component in `app/page.tsx`). No new npm packages were added.
- Phones and tablets use a bottom tab bar (Home, Sell, Stock, Expenses, More). "More" opens the menu drawer.
- Sell screen: product tiles (tap to add, quantity badge), category chips, cart beside the products from laptop width, a pinned "View sale" bar with the total on phones, and pop-up messages near the bottom of the screen.
- Phone card lists replace wide tables in Sales History and Stock Movement History.
- White theme only. A dark mode was added and then removed at the owner's request; do not reintroduce it.
- Escape closes pop-ups; form labels are linked to their inputs.
- `devIndicators: false` in `next.config.ts` hides the Next.js "N" badge that covered the Home tab.

## 74.4 Still to do

- Change the default passwords (the seeded demo passwords) before real use.
- Decide whether staff may add new products (they currently can, which sets the first price).
- Test receipt printing inside the installed iPhone PWA.
- Production mode (`npm run build` then `npm run start`). Note: login cookies are `secure` in production, so use the HTTPS Tailscale address, not `http://YOUR-TAILSCALE-IP:3000`.
