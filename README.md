<p align="center"><img src="docs/assets/banner.svg" alt="Provision Shop" width="100%"></p>

# Provision Shop Manager

A shop management system for a small provision store: sales, stock, expenses, reports and staff. It runs on the shop computer and is used from a phone as an installable web app.

## Why this project exists

A shop's till data is money: prices, profit, who sold what, and what is in stock. Most small shops keep it in a notebook or on a cloud app they do not control. I built this for a real shop, and the design question was not "how do I add features" but "what happens if a customer, an employee or someone on the internet tries to abuse it?"

So the system is built around three rules:

1. **Private by default.** It is reachable over a private Tailscale network, not the open internet.
2. **Nobody is trusted for long.** Sign-in is slow to guess, sessions expire, and dangerous actions ask you to prove yourself again.
3. **Staff see what staff need.** Owner and staff are different roles, and the server enforces it.

## See it working

<p align="center"><img src="docs/screenshots/dashboard.png" alt="Dashboard" width="100%"></p>

| Inventory | Staff management |
|---|---|
| <img src="docs/screenshots/inventory.png" alt="Inventory"> | <img src="docs/screenshots/staff-management.png" alt="Staff management"> |

| Sales | Reports | Settings |
|---|---|---|
| <img src="docs/screenshots/sales.png" alt="Sales"> | <img src="docs/screenshots/reports.png" alt="Reports"> | <img src="docs/screenshots/settings.png" alt="Settings"> |

Screenshots use a demo database with made-up products and sales.

## Security built in

<p align="center"><img src="docs/assets/layers.svg" alt="Defence in layers" width="100%"></p>

### 1. Signing in is hard to attack

<p align="center"><img src="docs/assets/login-defence.svg" alt="Login defence flow" width="100%"></p>

- **Passwords are hashed with scrypt** and a different random salt per user. The database never holds a password.
- **Comparison is constant time** (`crypto.timingSafeEqual`), so response timing does not leak how close a guess was.
- **Generic errors.** A wrong username and a wrong password give the same message.
- **Brute-force slowdown.** Failures are counted per username and per network address. Locks grow with each wrong attempt.

<p align="center"><img src="docs/assets/lockout-curve.svg" alt="Lockout curve" width="100%"></p>

<p align="center"><img src="docs/screenshots/login-lockout.png" alt="Lockout message on the login page" width="260"></p>

- **Passkeys (Face ID).** Login with WebAuthn, using a server-stored, expiring challenge, so there is no password to phish.

### 2. Sessions cannot be stolen from the database

- The session token is random. **Only its SHA-256 hash is stored**, so a leaked database does not hand out working sessions.
- Cookie flags: `httpOnly` (scripts cannot read it), `sameSite=lax` (blocks cross-site requests), `secure` in production.
- Sessions expire after 7 days.

### 3. Sensitive actions need a fresh proof

<p align="center"><img src="docs/assets/action-pass.svg" alt="One-time action pass" width="100%"></p>

Actions like clearing the activity log need a one-time pass. The owner re-enters the password or uses the passkey, receives a pass that works **once, for that action, for that user, within 5 minutes**. Only the pass hash is stored.

### 4. The browser and the network

- `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'` stop clickjacking.
- `X-Powered-By` is removed so the stack is not advertised.
- Private access over Tailscale, so the login page is not exposed to random scanners.

### 5. Roles and audit

- **Owner** has full access, **staff** are limited, and the server checks the role on each request.
- Sales and stock actions are recorded, so the owner can review what happened. Deactivating an account cuts access.

### 6. Data safety

SQLite backups use the online backup API, are checked with `integrity_check` after copying, and the newest 7 are kept. A backup you never tested is not a backup.

## Threats and how they are handled

| Threat | What an attacker tries | Control in this project |
|---|---|---|
| Password guessing | Try many passwords | Rate limit per user and per IP with growing lockouts |
| Stolen database | Read passwords or sessions | scrypt with salts, only session hashes stored |
| Timing attacks | Measure response time | `timingSafeEqual` |
| User enumeration | Learn which usernames exist | Same generic error for both failures |
| Session theft by script | Read the cookie with XSS | `httpOnly` cookie |
| Cross-site request | Trick a logged-in browser | `sameSite=lax` |
| Clickjacking | Hide the app in a frame | `X-Frame-Options`, CSP `frame-ancestors` |
| Left-open session | Wipe logs while owner is away | One-time action pass, 5 minute window |
| Phishing | Steal the password | Passkey login option |
| Staff overreach | Staff open owner features | Role checks on the server |
| Data loss | Disk failure or mistake | Verified backups, 7 kept |

## Honest limitations

- The login limiter is kept in memory, so it resets when the server restarts. That fits a one-shop server, but a larger deployment would store it.
- Security is only as good as the network setup. Keep it on Tailscale and keep the computer updated.
- This project has not had an independent penetration test.

## Tech stack

Next.js, React, TypeScript, Tailwind CSS, SQLite (`better-sqlite3`), SimpleWebAuthn, `xlsx`.

## Features

- **Sales and receipts:** record sales, browse history, print receipts from the phone app.
- **Inventory:** add products, receive stock, adjust with reasons, low-stock alerts, Excel import.
- **Expenses and reports:** log expenses and view reports across sales, stock and spending.
- **Dashboard:** a daily overview of how the shop is doing.
- **Phone app:** installable as a PWA.

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. The SQLite database is created in `data/` on first run and is not stored in the repo.

Face ID and passkeys need HTTPS or a trusted origin, so test them over Tailscale or a deployed URL.

### First run

On a fresh database the app creates an `owner` and a `ferka` (staff) account. Set `SHOP_OWNER_PASSWORD` and `SHOP_STAFF_PASSWORD` before the first start to choose their passwords. If you do not, random ones are printed once in the terminal. Change them after signing in. Existing databases keep their current passwords.

## Documentation

- [Operations guide](docs/OPERATIONS.md): daily workflow, backups, troubleshooting, updating.
- [Technical handoff spec](docs/HANDOFF_SPEC.md): architecture and implementation details.
