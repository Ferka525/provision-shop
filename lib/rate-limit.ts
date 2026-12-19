// ============================================================
// Simple attempt limiter for passwords (login, owner checks,
// password changes). Kept in memory: it resets when the server
// restarts, which is fine for a single-shop server.
//
// Rule: after FREE_ATTEMPTS failures for the same key, the key is
// locked for 1 minute, then 2, 4, 8... up to 15 minutes. A success
// clears the key. Failures older than 15 minutes are forgotten.
// ============================================================

type Entry = {
  failures: number;
  lastFailure: number;
  lockedUntil: number;
};

const MINUTE = 60 * 1000;
const FORGET_AFTER = 15 * MINUTE;
const MAX_LOCK = 15 * MINUTE;

// Survive hot reloads in development.
const store: Map<string, Entry> =
  ((globalThis as Record<string, unknown>).__shopRateLimit as Map<string, Entry>) ??
  new Map<string, Entry>();
(globalThis as Record<string, unknown>).__shopRateLimit = store;

function getEntry(key: string, now: number): Entry | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;

  if (now - entry.lastFailure > FORGET_AFTER && entry.lockedUntil <= now) {
    store.delete(key);
    return undefined;
  }

  return entry;
}

// Milliseconds until the key may try again (0 = allowed now).
export function lockRemaining(key: string): number {
  const now = Date.now();
  const entry = getEntry(key, now);
  return entry ? Math.max(0, entry.lockedUntil - now) : 0;
}

export function recordFailure(key: string, freeAttempts = 5): void {
  const now = Date.now();
  const entry = getEntry(key, now) ?? { failures: 0, lastFailure: now, lockedUntil: 0 };

  entry.failures += 1;
  entry.lastFailure = now;

  if (entry.failures >= freeAttempts) {
    const step = entry.failures - freeAttempts;
    entry.lockedUntil = now + Math.min(MINUTE * 2 ** step, MAX_LOCK);
  }

  store.set(key, entry);

  // Keep memory small.
  if (store.size > 5000) {
    for (const [storedKey, storedEntry] of store) {
      if (now - storedEntry.lastFailure > FORGET_AFTER) store.delete(storedKey);
    }
  }
}

export function recordSuccess(key: string): void {
  store.delete(key);
}

export function lockMessage(ms: number): string {
  const minutes = Math.ceil(ms / MINUTE);
  return minutes <= 1
    ? "Too many wrong attempts. Please wait about a minute and try again."
    : `Too many wrong attempts. Please wait about ${minutes} minutes and try again.`;
}

// Best-effort client address. Tailscale Serve sets X-Forwarded-For.
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip") || "direct";
}
