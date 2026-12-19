"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";

type Product = {
  id: number;
  name: string;
  category: string;
  buying_price: number;
  selling_price: number;
  stock: number;
  low_stock_level: number;
};

type CartItem = {
  product: Product;
  quantity: number;
};

const IDLE_LIMIT_MS = 5 * 60 * 1000;
const IDLE_WARNING_MS = 60 * 1000;
const LAST_ACTIVITY_STORAGE_KEY = "my_shop_last_activity";
const FACE_ID_AVAILABLE_STORAGE_KEY = "my_shop_face_id_available";

const menuItems: Array<{
  id: string;
  label: string;
  short: string;
  icon: IconName;
  group: "shop" | "manage";
  ownerOnly?: boolean;
}> = [
  { id: "dashboard", label: "Dashboard", short: "Home", icon: "dashboard", group: "shop" },
  { id: "sales", label: "Sales", short: "Sell", icon: "sales", group: "shop" },
  { id: "inventory", label: "Inventory", short: "Stock", icon: "inventory", group: "shop" },
  { id: "expenses", label: "Expenses", short: "Expenses", icon: "expenses", group: "shop" },
  { id: "reports", label: "Reports", short: "Reports", icon: "reports", group: "manage" },
  { id: "staff", label: "Staff Activity", short: "Staff", icon: "staff", group: "manage", ownerOnly: true },
  { id: "settings", label: "Settings", short: "Settings", icon: "settings", group: "manage", ownerOnly: true },
];

// Money as shown to people: -GH₵1,234.50 (sign first, thousands separated).
function formatCedis(amount: number): string {
  const value = Number(amount) || 0;
  const digits = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${value < 0 ? "-" : ""}GH₵${digits}`;
}

// Close a pop-up with the Escape key (desktop keyboards).
function useEscapeKey(active: boolean, onEscape: () => void) {
  const handler = useRef(onEscape);
  handler.current = onEscape;

  useEffect(() => {
    if (!active) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") handler.current();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);
}

/* =========================================================
   ICONS (inline SVG, no extra packages needed)
========================================================= */

type IconName =
  | "dashboard"
  | "sales"
  | "inventory"
  | "expenses"
  | "reports"
  | "staff"
  | "settings"
  | "menu"
  | "logout"
  | "alert"
  | "search"
  | "plus"
  | "minus"
  | "close"
  | "store"
  | "trash"
  | "receipt"
  | "chevron-right"
  | "trending"
  | "equals"
  | "faceid"
  | "eye"
  | "eye-off"
  | "sun"
  | "moon";

function Icon({
  name,
  className = "h-5 w-5",
}: {
  name: IconName;
  className?: string;
}) {
  const paths: Record<IconName, React.ReactNode> = {
    dashboard: (
      <>
        <rect x="3" y="3" width="7" height="9" rx="1.5" />
        <rect x="14" y="3" width="7" height="5" rx="1.5" />
        <rect x="14" y="12" width="7" height="9" rx="1.5" />
        <rect x="3" y="16" width="7" height="5" rx="1.5" />
      </>
    ),
    sales: (
      <>
        <circle cx="8" cy="21" r="1" />
        <circle cx="19" cy="21" r="1" />
        <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
      </>
    ),
    inventory: (
      <>
        <path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" />
        <path d="M12 22V12" />
        <path d="m3.3 7 8.7 5 8.7-5" />
        <path d="m7.5 4.27 9 5.15" />
      </>
    ),
    expenses: (
      <>
        <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
        <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
      </>
    ),
    reports: (
      <>
        <path d="M3 3v16a2 2 0 0 0 2 2h16" />
        <path d="M18 17V9" />
        <path d="M13 17V5" />
        <path d="M8 17v-3" />
      </>
    ),
    staff: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </>
    ),
    settings: (
      <>
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    menu: (
      <>
        <path d="M4 7h16" />
        <path d="M4 12h16" />
        <path d="M4 17h16" />
      </>
    ),
    logout: (
      <>
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <path d="m16 17 5-5-5-5" />
        <path d="M21 12H9" />
      </>
    ),
    alert: (
      <>
        <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
        <path d="M12 9v4" />
        <path d="M12 17h.01" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </>
    ),
    plus: (
      <>
        <path d="M5 12h14" />
        <path d="M12 5v14" />
      </>
    ),
    minus: <path d="M5 12h14" />,
    close: (
      <>
        <path d="M18 6 6 18" />
        <path d="m6 6 12 12" />
      </>
    ),
    store: (
      <>
        <path d="M3 9.5 5 4h14l2 5.5" />
        <path d="M3 9.5h18v1a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z" />
        <path d="M4.5 13.5V20h15v-6.5" />
        <path d="M10 20v-4h4v4" />
      </>
    ),
    trash: (
      <>
        <path d="M3 6h18" />
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
        <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      </>
    ),
    receipt: (
      <>
        <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
        <path d="M8 8h8" />
        <path d="M8 12h8" />
        <path d="M8 16h5" />
      </>
    ),
    "chevron-right": <path d="m9 18 6-6-6-6" />,
    trending: (
      <>
        <path d="m22 7-8.5 8.5-5-5L2 17" />
        <path d="M16 7h6v6" />
      </>
    ),
    equals: (
      <>
        <path d="M5 9h14" />
        <path d="M5 15h14" />
      </>
    ),
    faceid: (
      <>
        <path d="M3 7V5a2 2 0 0 1 2-2h2" />
        <path d="M17 3h2a2 2 0 0 1 2 2v2" />
        <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
        <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
        <path d="M8 14s1.5 2 4 2 4-2 4-2" />
        <path d="M9 9h.01" />
        <path d="M15 9h.01" />
      </>
    ),
    eye: (
      <>
        <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2" />
        <path d="M12 20v2" />
        <path d="m4.93 4.93 1.41 1.41" />
        <path d="m17.66 17.66 1.41 1.41" />
        <path d="M2 12h2" />
        <path d="M20 12h2" />
        <path d="m6.34 17.66-1.41 1.41" />
        <path d="m19.07 4.93-1.41 1.41" />
      </>
    ),
    moon: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />,
    "eye-off": (
      <>
        <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
        <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
        <path d="m2 2 20 20" />
      </>
    ),
  };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

const recentSales = [
  {
    time: "10:42 AM",
    staff: "John",
    items: 3,
    payment: "MoMo",
    total: "GH₵32.00",
  },
  {
    time: "10:08 AM",
    staff: "John",
    items: 7,
    payment: "Cash",
    total: "GH₵85.00",
  },
  {
    time: "9:51 AM",
    staff: "John",
    items: 4,
    payment: "Cash",
    total: "GH₵41.00",
  },
  {
    time: "9:34 AM",
    staff: "John",
    items: 2,
    payment: "MoMo",
    total: "GH₵18.00",
  },
];

const activities = [
  {
    person: "John",
    action: "Recorded a sale",
    detail: "GH₵32.00",
    time: "10:42 AM",
  },
  {
    person: "John",
    action: "Received stock",
    detail: "Milo 400g",
    time: "10:21 AM",
  },
  {
    person: "John",
    action: "Recorded a sale",
    detail: "GH₵85.00",
    time: "10:08 AM",
  },
  {
    person: "John",
    action: "Changed product price",
    detail: "Milo 400g",
    time: "Yesterday",
  },
];


type AuthUser = {
  id: number;
  name: string;
  role: string;
  username: string;
};

// Common stock adjustment reasons. "Other" lets staff type their own.
const ADJUST_OTHER = "Other (type reason)";

const ADJUST_REASONS: Record<"DECREASE" | "INCREASE", string[]> = {
  DECREASE: [
    "Damaged stock",
    "Expired stock",
    "Lost or missing stock",
    "Stolen stock",
    "Used in shop / personal use",
    "Given out free or as a sample",
    "Returned to supplier",
    "Stock count correction",
    ADJUST_OTHER,
  ],
  INCREASE: [
    "Found stock",
    "Stock count correction",
    "Customer returned item",
    "Received without a delivery record",
    "Free items from supplier",
    ADJUST_OTHER,
  ],
};

// Quick-pick notes. Tapping one fills the field; it can still be edited.
const RECEIVE_NOTE_SUGGESTIONS = [
  "Delivery from supplier",
  "Bought from market",
  "Restock from wholesaler",
  "Paid in cash",
  "Paid with MoMo",
  "Bought on credit",
  "New price from supplier",
];

const ADJUST_NOTE_SUGGESTIONS = [
  "Found during stock count",
  "Noticed while arranging shelf",
  "Packaging torn or leaking",
  "Past expiry date",
  "Reported by customer",
  "Confirmed with owner",
];

const EXPENSE_DESCRIPTION_SUGGESTIONS: Record<string, string[]> = {
  Transport: [
    "Taxi to market",
    "Trotro to wholesaler",
    "Okada for restock",
    "Delivery charge",
  ],
  Electricity: ["Prepaid meter top-up", "Electricity bill payment"],
  Water: ["Water bill payment", "Water for shop use"],
  Packaging: ["Polythene bags", "Paper bags", "Boxes and wrapping"],
  Rent: ["Monthly shop rent", "Rent advance"],
  Supplies: [
    "Cleaning supplies",
    "Receipt paper",
    "Price tags and markers",
    "Broom and mop",
  ],
  Other: [
    "Shop repairs",
    "Airtime or data for shop phone",
    "Security or watchman",
    "Assembly levy",
  ],
};

function SuggestionChips({
  suggestions,
  value,
  onSelect,
}: {
  suggestions: string[];
  value: string;
  onSelect: (suggestion: string) => void;
}) {
  if (suggestions.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {suggestions.map((suggestion) => {
        const selected = value.trim() === suggestion;

        return (
          <button
            key={suggestion}
            type="button"
            onClick={() => onSelect(selected ? "" : suggestion)}
            aria-pressed={selected}
            className={`min-h-8 rounded-full border px-3 py-1 text-[11px] font-medium transition active:scale-[0.97] ${
              selected
                ? "border-emerald-700 bg-emerald-700 text-white"
                : "border-stone-200 bg-white text-stone-600 hover:bg-white"
            }`}
          >
            {suggestion}
          </button>
        );
      })}
    </div>
  );
}

function LoginScreen({
  onLogin,
}: {
  onLogin: (user: AuthUser) => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [passkeyAvailable, setPasskeyAvailable] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const isIPhone = /iPhone|iPad|iPod/i.test(navigator.userAgent);

    if (!isIPhone) {
      setPasskeyAvailable(false);
      return;
    }

    const secureWebAuthn =
      window.isSecureContext &&
      typeof window.PublicKeyCredential !== "undefined";

    let librarySupportsWebAuthn = false;

    try {
      librarySupportsWebAuthn = browserSupportsWebAuthn();
    } catch {
      librarySupportsWebAuthn = false;
    }

    let rememberedFaceID = false;

    try {
      rememberedFaceID =
        localStorage.getItem(
          FACE_ID_AVAILABLE_STORAGE_KEY
        ) === "1";
    } catch {}

    // iOS PWAs can occasionally report a different WebAuthn capability
    // through the helper after a logout/remount. Use the native API and
    // the remembered registration state as fallbacks so the Face ID
    // option does not disappear.
    setPasskeyAvailable(
      secureWebAuthn ||
      librarySupportsWebAuthn ||
      rememberedFaceID
    );
  }, []);

  const submitLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");

    if (!username.trim() || !password) {
      setError("Enter your username and password.");
      return;
    }

    try {
      setLoading(true);

      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Invalid username or password.");
      }

      try {
        localStorage.setItem(
          LAST_ACTIVITY_STORAGE_KEY,
          String(Date.now())
        );
      } catch {}

      onLogin(data.user);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to sign in."
      );
    } finally {
      setLoading(false);
    }
  };

  const signInWithFaceID = async () => {
    setError("");

    try {
      setPasskeyLoading(true);

      const optionsResponse = await fetch(
        "/api/auth/passkey/login/options",
        {
          method: "POST",
          cache: "no-store",
        }
      );

      const optionsData = await optionsResponse.json();

      if (!optionsResponse.ok || !optionsData.options) {
        throw new Error(
          optionsData.error || "Unable to start Face ID sign-in."
        );
      }

      const authenticationResponse = await startAuthentication({
        optionsJSON: optionsData.options,
      });

      const verifyResponse = await fetch(
        "/api/auth/passkey/login/verify",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(authenticationResponse),
        }
      );

      const verifyData = await verifyResponse.json();

      if (!verifyResponse.ok || !verifyData.success) {
        throw new Error(
          verifyData.error || "Face ID sign-in failed."
        );
      }

      try {
        localStorage.setItem(
          LAST_ACTIVITY_STORAGE_KEY,
          String(Date.now())
        );
        localStorage.setItem(
          FACE_ID_AVAILABLE_STORAGE_KEY,
          "1"
        );
      } catch {}

      onLogin(verifyData.user);
    } catch (error) {
      console.error("Face ID sign-in failed:", error);

      setError(
        error instanceof Error
          ? error.message
          : "Face ID sign-in was cancelled or failed."
      );
    } finally {
      setPasskeyLoading(false);
    }
  };

  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="relative min-h-screen bg-[#f5f5f4] text-stone-900">
      <div className="flex min-h-screen items-center justify-center px-5 py-10">
        <div className="page-enter w-full max-w-[400px]">
          <div className="mb-7 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <Icon name="store" className="h-6 w-6" />
            </div>

            <div>
              <h1 className="text-[20px] font-semibold tracking-tight text-stone-900">
                My Shop
              </h1>
              <p className="text-[13px] text-stone-500">Point of sale</p>
            </div>
          </div>

          <form
            onSubmit={submitLogin}
            className="rounded-2xl border border-stone-200 bg-white p-6 shadow-[0_1px_2px_rgba(28,25,23,0.04)] sm:p-7"
          >
            <div className="mb-6">
              <h2 className="text-[17px] font-semibold text-stone-900">
                Sign in
              </h2>
              <p className="mt-1 text-[13px] text-stone-500">
                Use the username and password the owner gave you.
              </p>
            </div>

            {error && (
              <div role="alert" className="pop-in mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3">
                <p className="text-[13px] font-medium text-red-800">
                  {error}
                </p>
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label htmlFor="login-username" className="mb-1.5 block text-[13px] font-medium text-stone-700">
                  Username
                </label>
                <input
                  id="login-username"
                  type="text"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Enter username"
                  className="h-12 w-full rounded-xl border border-stone-200 bg-white px-3.5 text-[15px] outline-none"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="mb-1.5 block text-[13px] font-medium text-stone-700">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="current-password"
                    placeholder="Enter password"
                    className="h-12 w-full rounded-xl border border-stone-200 bg-white pl-3.5 pr-12 text-[15px] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                  >
                    <Icon name={showPassword ? "eye-off" : "eye"} className="h-[18px] w-[18px]" />
                  </button>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || passkeyLoading}
              className="mt-6 h-12 w-full rounded-xl bg-emerald-700 text-[15px] font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? "Signing in..." : "Sign in"}
            </button>

            {passkeyAvailable && (
              <>
                <div className="my-4 flex items-center gap-3">
                  <div className="h-px flex-1 bg-stone-200" />
                  <span className="text-[12px] text-stone-400">or</span>
                  <div className="h-px flex-1 bg-stone-200" />
                </div>

                <button
                  type="button"
                  onClick={signInWithFaceID}
                  disabled={loading || passkeyLoading}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white text-[15px] font-semibold text-stone-800 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Icon name="faceid" className="h-5 w-5" />
                  {passkeyLoading
                    ? "Waiting for Face ID..."
                    : "Sign in with Face ID"}
                </button>

                <p className="mt-3 text-center text-[12px] leading-4 text-stone-400">
                  Works on this iPhone once Face ID is turned on in Settings.
                </p>
              </>
            )}
          </form>

          <p className="mt-5 text-center text-[12px] text-stone-400">
            Forgot your password? Ask the shop owner to help you.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  const [activePage, setActivePageState] = useState("dashboard");

  // The current page is kept in the address (#inventory, #sales...) so a
  // reload, or reopening the app, returns to the same page.
  const setActivePage = (page: string) => {
    setActivePageState(page);

    try {
      const hash = page === "dashboard" ? "" : `#${page}`;
      window.history.replaceState(null, "", `${window.location.pathname}${hash}`);
    } catch {}
  };
  const [mobileMenu, setMobileMenu] = useState(false);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [ownerProfileImage, setOwnerProfileImage] = useState("");
  const [checkingAuth, setCheckingAuth] = useState(true);

  const idleLogoutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityTime = useRef(Date.now());

  const [products, setProducts] = useState<Product[]>([]);

  const [loadingProducts, setLoadingProducts] = useState(true);
  const [idleWarning, setIdleWarning] = useState(false);

  const currentMenu = menuItems.find(
    (item) => item.id === activePage
  );

  const isOwnerUser = String(authUser?.role ?? "").toLowerCase() === "owner";

  // Shop name from Settings, shown in the menu.
  const [shopName, setShopName] = useState("My Shop");

  useEffect(() => {
    if (!authUser) return;

    let cancelled = false;

    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (!cancelled && typeof data?.shopName === "string" && data.shopName) {
          setShopName(data.shopName);
        }
      })
      .catch(() => {});

    const onNameUpdated = (event: Event) => {
      const name = (event as CustomEvent<string>).detail;
      if (typeof name === "string" && name.trim()) setShopName(name.trim());
    };

    window.addEventListener("my-shop-name-updated", onNameUpdated);

    return () => {
      cancelled = true;
      window.removeEventListener("my-shop-name-updated", onNameUpdated);
    };
  }, [authUser]);

  // Light theme only. Clear any dark choice saved by an earlier version.
  useEffect(() => {
    document.documentElement.classList.remove("dark");

    try {
      localStorage.removeItem("my_shop_theme");
    } catch {}
  }, []);

  useEffect(() => {
    if (!authUser) return;

    const fromAddress = window.location.hash.replace("#", "");
    const item = menuItems.find((menuItem) => menuItem.id === fromAddress);

    if (item && (!item.ownerOnly || isOwnerUser)) {
      setActivePageState(item.id);
    }
  }, [authUser, isOwnerUser]);

  const lowStockCount = products.filter(
    (product) => Number(product.stock) <= Number(product.low_stock_level)
  ).length;

  const logout = async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
      });
    } catch (error) {
      console.error("Logout failed:", error);
    } finally {
      try {
        localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
      } catch {}

      setIdleWarning(false);
      setMobileMenu(false);
      setAuthUser(null);
      setActivePage("dashboard");
    }
  };

  const authCheckStarted = useRef(false);

  useEffect(() => {
    if (authCheckStarted.current) {
      return;
    }

    authCheckStarted.current = true;

    const checkAuthentication = async () => {
      try {
        let lastActivity = 0;

        try {
          lastActivity = Number(
            localStorage.getItem(
              LAST_ACTIVITY_STORAGE_KEY
            )
          );
        } catch {}

        if (
          Number.isFinite(lastActivity) &&
          lastActivity > 0 &&
          Date.now() - lastActivity >= IDLE_LIMIT_MS
        ) {
          await fetch("/api/auth/logout", {
            method: "POST",
          });

          try {
            localStorage.removeItem(
              LAST_ACTIVITY_STORAGE_KEY
            );
          } catch {}

          setAuthUser(null);
          return;
        }

        const response = await fetch("/api/auth/me", {
          cache: "no-store",
        });

        const data = await response.json();

        if (response.ok && data.success && data.user) {
          setAuthUser(data.user);
          if (String(data.user.role).toLowerCase() === "owner") {
            try {
              const settingsResponse = await fetch("/api/settings", { cache: "no-store" });
              const settingsData = await settingsResponse.json();
              if (settingsResponse.ok) setOwnerProfileImage(settingsData.settings?.ownerProfileImage || "");
            } catch {}
          }
        } else {
          setAuthUser(null);
        }
      } catch (error) {
        console.error("Authentication check failed:", error);
        setAuthUser(null);
      } finally {
        setCheckingAuth(false);
      }
    };

    checkAuthentication();
  }, []);

  useEffect(() => {
    const handleProfileUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<string>;
      setOwnerProfileImage(customEvent.detail || "");
    };
    window.addEventListener("my-shop-profile-updated", handleProfileUpdate);
    return () => window.removeEventListener("my-shop-profile-updated", handleProfileUpdate);
  }, []);

  useEffect(() => {
    if (!authUser) {
      if (idleLogoutTimer.current) {
        clearTimeout(idleLogoutTimer.current);
        idleLogoutTimer.current = null;
      }
      setIdleWarning(false);
      return;
    }

    let warningTimer: ReturnType<typeof setTimeout> | null = null;

    const readLastActivity = () => {
      try {
        const stored = Number(
          localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY)
        );

        if (Number.isFinite(stored) && stored > 0) {
          return stored;
        }
      } catch {}

      return Date.now();
    };

    const saveActivity = (timestamp = Date.now()) => {
      lastActivityTime.current = timestamp;

      try {
        localStorage.setItem(
          LAST_ACTIVITY_STORAGE_KEY,
          String(timestamp)
        );
      } catch {}
    };

    const performIdleLogout = async () => {
      try {
        await fetch("/api/auth/logout", {
          method: "POST",
        });
      } catch (error) {
        console.error("Idle logout failed:", error);
      } finally {
        try {
          localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
        } catch {}

        setIdleWarning(false);
        setMobileMenu(false);
        setAuthUser(null);
        setActivePage("dashboard");
      }
    };

    const scheduleIdleLogout = () => {
      if (idleLogoutTimer.current) {
        clearTimeout(idleLogoutTimer.current);
        idleLogoutTimer.current = null;
      }

      if (warningTimer) {
        clearTimeout(warningTimer);
        warningTimer = null;
      }

      const elapsed =
        Date.now() - lastActivityTime.current;

      const remaining = Math.max(
        IDLE_LIMIT_MS - elapsed,
        0
      );

      if (remaining <= IDLE_WARNING_MS) {
        setIdleWarning(true);

        warningTimer = setTimeout(() => {
          if (
            Date.now() - lastActivityTime.current >=
            IDLE_LIMIT_MS
          ) {
            void performIdleLogout();
          } else {
            scheduleIdleLogout();
          }
        }, remaining);
      } else {
        warningTimer = setTimeout(() => {
          setIdleWarning(true);
          scheduleIdleLogout();
        }, remaining - IDLE_WARNING_MS);
      }

      idleLogoutTimer.current = setTimeout(() => {
        if (
          Date.now() - lastActivityTime.current >=
          IDLE_LIMIT_MS
        ) {
          void performIdleLogout();
        } else {
          scheduleIdleLogout();
        }
      }, remaining);
    };

    const recordActivity = () => {
      saveActivity();
      setIdleWarning(false);
      scheduleIdleLogout();
    };

    const handleResume = () => {
      const storedActivity = readLastActivity();
      lastActivityTime.current = storedActivity;

      const elapsed = Date.now() - storedActivity;

      if (elapsed >= IDLE_LIMIT_MS) {
        void performIdleLogout();
        return;
      }

      if (elapsed >= IDLE_LIMIT_MS - IDLE_WARNING_MS) {
        setIdleWarning(true);
      } else {
        setIdleWarning(false);
      }

      scheduleIdleLogout();
    };

    lastActivityTime.current = readLastActivity();

    // If iOS suspended the PWA for several minutes, timers may not fire.
    // Check the persisted timestamp immediately when the app resumes.
    if (
      Date.now() - lastActivityTime.current >=
      IDLE_LIMIT_MS
    ) {
      void performIdleLogout();
      return;
    }

    scheduleIdleLogout();

    const activityEvents = [
      "mousedown",
      "keydown",
      "touchstart",
      "pointerdown",
      "click",
    ] as const;

    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, recordActivity, {
        passive: true,
      });
    });

    document.addEventListener(
      "visibilitychange",
      handleResume
    );

    window.addEventListener("pageshow", handleResume);
    window.addEventListener("focus", handleResume);

    return () => {
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, recordActivity);
      });

      document.removeEventListener(
        "visibilitychange",
        handleResume
      );

      window.removeEventListener("pageshow", handleResume);
      window.removeEventListener("focus", handleResume);

      if (idleLogoutTimer.current) {
        clearTimeout(idleLogoutTimer.current);
        idleLogoutTimer.current = null;
      }

      if (warningTimer) {
        clearTimeout(warningTimer);
      }
    };
  }, [authUser]);

  const loadProducts = async () => {
    try {
      setLoadingProducts(true);

      const response = await fetch("/api/products", {
        cache: "no-store",
      });

      const data = await response.json();

      if (data.success) {
        setProducts(data.products);
      }
    } catch (error) {
      console.error("Failed to load products:", error);
    } finally {
      setLoadingProducts(false);
    }
  };

  useEffect(() => {
    if (authUser) {
      loadProducts();
    }
  }, [authUser]);

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f5f4]">
        <div className="text-sm text-stone-400">
          Checking your account...
        </div>
      </div>
    );
  }

  if (!authUser) {
    return <LoginScreen onLogin={setAuthUser} />;
  }

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#f5f5f4] text-stone-900">
        <style jsx global>{`
          html {
            -webkit-text-size-adjust: 100%;
            text-size-adjust: 100%;
          }

          body {
            margin: 0;
            min-width: 320px;
            overscroll-behavior-x: none;
          }

          button,
          input,
          select,
          textarea {
            -webkit-tap-highlight-color: transparent;
          }

          button {
            touch-action: manipulation;
          }

          .liquid-glass,
          .liquid-glass-strong {
            background: #ffffff;
            border: 1px solid #e7e5e4;
            box-shadow: 0 1px 2px rgba(28, 25, 23, 0.04);
          }

          .liquid-button {
            box-shadow: none;
          }

          .shop-print-root {
            display: none;
          }

          @media (max-width: 639px) {
            .mobile-safe-top {
              padding-top: env(safe-area-inset-top);
            }

            .mobile-safe-bottom {
              padding-bottom: env(safe-area-inset-bottom);
            }

            .mobile-content {
              padding-left: max(16px, env(safe-area-inset-left));
              padding-right: max(16px, env(safe-area-inset-right));
              padding-bottom: calc(96px + env(safe-area-inset-bottom));
            }

            .mobile-sidebar {
              padding-top: env(safe-area-inset-top);
              padding-bottom: env(safe-area-inset-bottom);
            }

            .mobile-header {
              min-height: 68px;
              height: auto;
              padding-top: max(8px, env(safe-area-inset-top));
              padding-bottom: 8px;
            }

            input,
            select,
            textarea {
              font-size: 16px;
            }

            .mobile-scroll-x {
              -webkit-overflow-scrolling: touch;
              scrollbar-width: none;
            }

            .mobile-scroll-x::-webkit-scrollbar {
              display: none;
            }
          }

          @media (prefers-reduced-motion: reduce) {
            *,
            *::before,
            *::after {
              scroll-behavior: auto !important;
              animation-duration: 0.01ms !important;
              animation-iteration-count: 1 !important;
              transition-duration: 0.01ms !important;
            }
          }

          @media print {
            body * {
              visibility: hidden !important;
            }

            .shop-print-root,
            .shop-print-root * {
              visibility: visible !important;
            }

            .shop-print-root {
              display: block !important;
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: 100% !important;
              min-height: 100vh !important;
              padding: 24px !important;
              background: white !important;
              color: #111827 !important;
            }

            .shop-print-root .print-receipt {
              width: 100%;
              max-width: 420px;
              margin: 0 auto;
              font-family: Arial, Helvetica, sans-serif;
            }

            .shop-print-root table {
              width: 100%;
              border-collapse: collapse;
              font-size: 12px;
            }

            .shop-print-root th {
              padding-bottom: 8px;
              text-align: left;
              border-bottom: 1px solid #d1d5db;
            }

            .shop-print-root td {
              padding: 8px 0;
              border-bottom: 1px solid #f3f4f6;
              vertical-align: top;
            }

            .shop-print-root .print-qty {
              width: 45px;
              text-align: center;
            }

            .shop-print-root .print-price {
              text-align: right;
              white-space: nowrap;
            }
          }
        `}</style>
      {idleWarning && (
        <div className="fixed inset-x-0 top-4 z-[100] flex justify-center px-4">
          <div
            role="alert"
            className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-4 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-lg text-amber-600">
                !
              </div>

              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-stone-900">
                  You will be signed out soon
                </div>

                <p className="mt-1 text-xs leading-5 text-stone-500">
                  You have been inactive for 4 minutes. You will be
                  signed out in 1 minute unless you continue using the
                  system.
                </p>

                <button
                  type="button"
                  onClick={() => {
                    lastActivityTime.current = Date.now();
                    setIdleWarning(false);
                  }}
                  className="mt-3 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  Stay signed in
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex min-h-screen">
        {mobileMenu && (
          <button
            aria-label="Close menu"
            className="modal-overlay fixed inset-0 z-40 bg-stone-950/30 lg:hidden"
            onClick={() => setMobileMenu(false)}
          />
        )}

        {/* SIDEBAR (desktop) / MENU DRAWER (phone) */}

        <aside
          className={`mobile-sidebar fixed inset-y-0 left-0 z-50 flex w-[280px] max-w-[86vw] flex-col border-r border-stone-200 bg-white transition-transform duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-[248px] lg:max-w-none lg:translate-x-0 lg:shadow-none ${
            mobileMenu ? "translate-x-0 shadow-2xl" : "-translate-x-full"
          }`}
        >
          <div className="flex h-16 shrink-0 items-center gap-3 px-5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <Icon name="store" className="h-5 w-5" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-semibold tracking-tight text-stone-900">
                {shopName}
              </div>
              <div className="text-[11px] text-stone-500">Point of sale</div>
            </div>

            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMobileMenu(false)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 lg:hidden"
            >
              <Icon name="close" className="h-5 w-5" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
            {(["shop", "manage"] as const).map((group) => {
              const items = menuItems.filter(
                (item) =>
                  item.group === group &&
                  (!item.ownerOnly || authUser.role.toLowerCase() === "owner")
              );

              if (items.length === 0) return null;

              return (
                <div key={group} className="mb-5">
                  <div className="mb-1.5 px-3 text-[11px] font-medium text-stone-400">
                    {group === "shop" ? "Shop" : "Manage"}
                  </div>

                  <div className="space-y-0.5">
                    {items.map((item) => {
                      const active = activePage === item.id;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-nav={item.id}
                          aria-current={active ? "page" : undefined}
                          onClick={() => {
                            setActivePage(item.id);
                            setMobileMenu(false);
                          }}
                          className={`flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13.5px] ${
                            active
                              ? "bg-emerald-50 font-semibold text-emerald-900"
                              : "font-medium text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                          }`}
                        >
                          <Icon
                            name={item.icon}
                            className={`h-[18px] w-[18px] shrink-0 ${
                              active ? "text-emerald-700" : "text-stone-400"
                            }`}
                          />
                          <span className="flex-1">{item.label}</span>
                          {item.id === "inventory" && lowStockCount > 0 && (
                            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              {lowStockCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>

          <div className="border-t border-stone-200 p-3">
            <div className="flex items-center gap-3 rounded-lg px-2 py-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-stone-800 text-sm font-semibold text-white">
                {authUser.role.toLowerCase() === "owner" && ownerProfileImage ? (
                  <img src={ownerProfileImage} alt="Owner profile" className="h-full w-full object-cover" />
                ) : (
                  authUser.name.charAt(0).toUpperCase()
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold text-stone-900">
                  {authUser.name}
                </div>
                <div className="text-[11px] text-stone-500">
                  {authUser.role.toLowerCase() === "owner" ? "Owner" : "Staff"}
                </div>
              </div>

              <button
                type="button"
                onClick={logout}
                title="Sign out"
                aria-label="Sign out"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-stone-500 hover:bg-red-50 hover:text-red-600"
              >
                <Icon name="logout" className="h-[18px] w-[18px]" />
              </button>
            </div>
          </div>
        </aside>

        {/* MAIN */}

        <main className="min-w-0 flex-1">
          <header className="mobile-safe-top mobile-header sticky top-0 z-30 flex h-16 items-center justify-between border-b border-stone-200 bg-white/95 px-4 sm:px-8">
            <div className="min-w-0">
              <h1 className="truncate text-[17px] font-semibold tracking-tight text-stone-900">
                {currentMenu?.label}
              </h1>

              <p className="hidden text-[11.5px] text-stone-500 sm:block">
                {new Date().toLocaleDateString("en-GB", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActivePage("inventory")}
                title={
                  lowStockCount > 0
                    ? `${lowStockCount} ${lowStockCount === 1 ? "product is" : "products are"} low on stock`
                    : "Stock levels are fine"
                }
                className={`flex h-10 items-center gap-2 rounded-lg border px-3 text-[12.5px] font-medium ${
                  lowStockCount > 0
                    ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                    : "border-stone-200 bg-white text-stone-500 hover:bg-stone-50"
                }`}
              >
                <Icon name="alert" className="h-4 w-4" />
                <span className="hidden sm:inline">
                  {lowStockCount > 0 ? `${lowStockCount} low stock` : "Stock OK"}
                </span>
                {lowStockCount > 0 && (
                  <span className="sm:hidden">{lowStockCount}</span>
                )}
              </button>

              <div className="hidden items-center gap-2.5 rounded-lg border border-stone-200 bg-white py-1.5 pl-1.5 pr-3 lg:flex">
                <div className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-stone-800 text-[11px] font-semibold text-white">
                  {authUser.role.toLowerCase() === "owner" && ownerProfileImage ? (
                    <img src={ownerProfileImage} alt="Owner profile" className="h-full w-full object-cover" />
                  ) : (
                    authUser.name.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="text-[12.5px] font-medium text-stone-700">
                  {authUser.name}
                </div>
              </div>
            </div>
          </header>

          <div key={activePage} className="page-enter mobile-content p-4 pb-28 sm:p-8 lg:pb-8">
            {activePage === "dashboard" && (
              <Dashboard
                products={products}
                greetingName={
                  String(authUser.role).toLowerCase() === "owner"
                    ? "Mum"
                    : authUser.name
                }
              />
            )}

            {activePage === "sales" && (
              <SalesPage
                products={products}
                loadingProducts={loadingProducts}
                refreshProducts={loadProducts}
                currentUserId={authUser.id}
                currentUserName={authUser.name}
                isOwner={authUser.role.toLowerCase() === "owner"}
              />
            )}

            {activePage === "inventory" && (
              <InventoryPage
                products={products}
                loadingProducts={loadingProducts}
                currentUserId={authUser.id}
                isOwner={authUser.role.toLowerCase() === "owner"}
              />
            )}

            {activePage === "expenses" && (
              <ExpensesPage currentUserId={authUser.id} isOwner={authUser.role.toLowerCase() === "owner"} />
            )}

            {activePage === "reports" && (
              <ReportsPage />
            )}

            {activePage === "staff" && isOwnerUser && (
              <StaffPage />
            )}

            {activePage === "settings" && authUser.role.toLowerCase() === "owner" && (
              <SettingsPage />
            )}
          </div>
        </main>

        {/* BOTTOM TABS (phones and tablets) */}

        <nav
          aria-label="Main"
          className="mobile-safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white lg:hidden"
        >
          <div className="mx-auto grid max-w-lg grid-cols-5">
            {menuItems
              .filter((item) => item.group === "shop")
              .map((item) => {
                const active = activePage === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    data-nav={item.id}
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      setActivePage(item.id);
                      setMobileMenu(false);
                      window.scrollTo({ top: 0 });
                    }}
                    className={`relative flex h-[60px] flex-col items-center justify-center gap-1 text-[10.5px] font-medium ${
                      active ? "text-emerald-700" : "text-stone-500"
                    }`}
                  >
                    {active && (
                      <span className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-emerald-600" />
                    )}
                    <Icon name={item.icon} className="h-[22px] w-[22px]" />
                    {item.short}
                  </button>
                );
              })}

            <button
              type="button"
              data-nav="more"
              onClick={() => setMobileMenu(true)}
              className={`relative flex h-[60px] flex-col items-center justify-center gap-1 text-[10.5px] font-medium ${
                ["reports", "staff", "settings"].includes(activePage)
                  ? "text-emerald-700"
                  : "text-stone-500"
              }`}
            >
              {["reports", "staff", "settings"].includes(activePage) && (
                <span className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-emerald-600" />
              )}
              <Icon name="menu" className="h-[22px] w-[22px]" />
              More
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}

/* =========================================================
   DASHBOARD
========================================================= */

function Dashboard({
  products,
  greetingName,
}: {
  products: Product[];
  greetingName: string;
}) {
  const [dashboard, setDashboard] =
    useState<any>(null);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const loadDashboard = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch(
        "/api/dashboard",
        {
          cache: "no-store",
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error ||
            "Failed to load dashboard."
        );
      }

      setDashboard(data);
    } catch (error) {
      console.error(error);

      setError(
        error instanceof Error
          ? error.message
          : "Failed to load dashboard."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const lowStockProducts =
    dashboard?.lowStock ?? [];

  const todaySales =
    dashboard?.today?.sales ?? 0;

  const todayProfit =
    dashboard?.today?.profit ?? 0;

  const todayExpenses =
    dashboard?.today?.expenses ?? 0;

  const transactions =
    dashboard?.today?.transactions ?? 0;

  const recentSales =
    dashboard?.recentSales ?? [];

  const [showAllRecentSales, setShowAllRecentSales] = useState(false);
  const [showAllLowStock, setShowAllLowStock] = useState(false);

  const visibleRecentSales = showAllRecentSales
    ? recentSales
    : recentSales.slice(0, 5);

  const visibleLowStockProducts = showAllLowStock
    ? lowStockProducts
    : lowStockProducts.slice(0, 5);

  const hourlySales =
    dashboard?.hourlySales ?? [];

  const maxHourlySale = Math.max(
    ...hourlySales.map(
      (item: any) => Number(item.total)
    ),
    1
  );

  const formatMoney = (amount: number) => formatCedis(amount);

  const [greeting, setGreeting] = useState("Good morning");

  useEffect(() => {
    const hour = new Date().getHours();

    if (hour >= 5 && hour < 12) {
      setGreeting("Good morning");
    } else if (hour >= 12 && hour < 18) {
      setGreeting("Good afternoon");
    } else {
      setGreeting("Good evening");
    }
  }, []);

  const formatTime = (dateString: string) => {
    const date = new Date(
      `${dateString.replace(" ", "T")}Z`
    );

    return date.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1400px]">
        <div className="mb-7">
          <h2 className="text-2xl font-bold tracking-tight text-stone-950">
            {greeting}, {greetingName}
          </h2>

          <p className="mt-1 text-sm text-stone-500">
            Here&apos;s what is happening in your
            shop today.
          </p>
        </div>

        <div className="flex min-h-[300px] items-center justify-center rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <div className="text-sm text-stone-400">
            Loading shop information...
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-[1400px]">
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6">
          <h2 className="font-semibold text-red-700">
            Dashboard error
          </h2>

          <p className="mt-1 text-sm text-red-600">
            {error}
          </p>

          <button
            onClick={loadDashboard}
            className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      {/* HEADER */}

      <div className="mb-7">
        <h2 className="text-2xl font-bold tracking-tight text-stone-950">
          {greeting}, {greetingName}
        </h2>

        <p className="mt-1 text-sm text-stone-500">
          Here&apos;s what is happening in your
          shop today.
        </p>
      </div>

      {/* STAT CARDS */}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Today&apos;s Sales"
          value={formatMoney(todaySales)}
          detail={`${transactions} ${
            transactions === 1
              ? "transaction"
              : "transactions"
          }`}
          icon="₵"
        />

        <StatCard
          title="Gross Profit"
          value={formatMoney(todayProfit)}
          detail="Based on recorded product costs"
          icon="↗"
        />

        <StatCard
          title="Expenses"
          value={formatMoney(todayExpenses)}
          detail="Recorded today"
          icon="−"
        />

        <StatCard
          title="Low Stock"
          value={lowStockProducts.length.toString()}
          detail="Items need attention"
          icon="!"
          warning={
            lowStockProducts.length > 0
          }
        />
      </div>

      {/* SALES + LOW STOCK */}

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        {/* SALES TODAY */}

        <section className="rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)] p-5">
          <div className="mb-6 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-stone-950">
                Sales today
              </h3>

              <p className="mt-1 text-xs text-stone-400">
                Sales recorded throughout the day
              </p>
            </div>

            <button
              onClick={loadDashboard}
              className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50"
            >
              Refresh
            </button>
          </div>

          {hourlySales.length === 0 ? (
            <div className="flex min-h-[250px] items-center justify-center">
              <div className="text-center">
                <div className="text-3xl">
                  ₵
                </div>

                <p className="mt-3 text-sm font-semibold text-stone-600">
                  No sales yet today
                </p>

                <p className="mt-1 text-xs text-stone-400">
                  Sales will appear here as they
                  are recorded.
                </p>
              </div>
            </div>
          ) : (
      <div className="space-y-5">
              {hourlySales.map(
                (item: any) => {
                  const amount =
                    Number(item.total);

                  const width =
                    `${Math.max(
                      (amount /
                        maxHourlySale) *
                        100,
                      5
                    )}%`;

                  const hour =
                    Number(item.hour);

                  const label =
                    new Date(
                      2000,
                      0,
                      1,
                      hour
                    ).toLocaleTimeString(
                      [],
                      {
                        hour: "numeric",
                      }
                    );

                  return (
                    <SalesBar
                      key={item.hour}
                      time={label}
                      amount={formatMoney(
                        amount
                      )}
                      width={width}
                    />
                  );
                }
              )}
            </div>
          )}
        </section>

        {/* LOW STOCK */}

        <section className="rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)] p-5">
          <div className="mb-5">
            <h3 className="font-semibold text-stone-950">
              Stock needing attention
            </h3>

            <p className="mt-1 text-xs text-stone-400">
              Products that may need restocking
            </p>
          </div>

          {lowStockProducts.length === 0 ? (
            <div className="rounded-xl bg-emerald-50 p-4">
              <div className="text-sm font-semibold text-emerald-700">
                Stock looks good
              </div>

              <div className="mt-1 text-xs text-emerald-600">
                No products are currently below
                their stock threshold.
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              {visibleLowStockProducts.map(
                (product: Product) => (
                  <div
                    key={product.id}
                    className="flex items-center justify-between rounded-xl px-2 py-3 hover:bg-stone-50"
                  >
                    <div>
                      <div className="text-sm font-medium text-stone-800">
                        {product.name}
                      </div>

                      <div className="mt-0.5 text-[11px] text-stone-400">
                        {product.category}
                      </div>
                    </div>

                    <span className="rounded-full bg-red-50 px-2.5 py-1 text-[10px] font-semibold text-red-600">
                      {product.stock} left
                    </span>
                  </div>
                )
              )}

              {lowStockProducts.length > 5 && (
                <div className="flex items-center justify-between border-t border-stone-100 pt-3">
                  <span className="text-xs text-stone-400">
                    {showAllLowStock
                      ? `Showing all ${lowStockProducts.length} products`
                      : `${lowStockProducts.length - 5} more products`}
                  </span>

                  <button
                    type="button"
                    onClick={() =>
                      setShowAllLowStock((current) => !current)
                    }
                    className="text-xs font-semibold text-stone-700 hover:text-stone-950"
                  >
                    {showAllLowStock ? "Show less" : "Show more"}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* RECENT TRANSACTIONS */}

      <div className="mt-5">
        <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
            <div>
              <h3 className="font-semibold text-stone-950">
                Recent transactions
              </h3>

              <p className="mt-1 text-xs text-stone-400">
                Latest sales recorded in the shop
              </p>
            </div>

            <button
              onClick={loadDashboard}
              className="text-xs font-medium text-stone-500 hover:text-stone-900"
            >
              Refresh
            </button>
          </div>

          {recentSales.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-semibold text-stone-600">
                No transactions yet
              </p>

              <p className="mt-1 text-xs text-stone-400">
                Completed sales will appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-left">
                <thead>
                  <tr className="border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-400">
                    <th className="px-5 py-3 font-semibold">
                      Time
                    </th>

                    <th className="px-5 py-3 font-semibold">
                      Staff
                    </th>

                    <th className="px-5 py-3 font-semibold">
                      Items
                    </th>

                    <th className="px-5 py-3 font-semibold">
                      Payment
                    </th>

                    <th className="px-5 py-3 text-right font-semibold">
                      Total
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {visibleRecentSales.map(
                    (sale: any) => (
                      <tr
                        key={sale.id}
                        className="border-b border-stone-50 last:border-0"
                      >
                        <td className="px-5 py-3.5 text-xs text-stone-500">
                          {formatTime(
                            sale.created_at
                          )}
                        </td>

                        <td className="px-5 py-3.5 text-xs font-medium text-stone-700">
                          {sale.staff}
                        </td>

                        <td className="px-5 py-3.5 text-xs text-stone-500">
                          {sale.item_count}
                        </td>

                        <td className="px-5 py-3.5">
                          <span className="rounded-full bg-stone-100 px-2 py-1 text-[10px] font-medium text-stone-600">
                            {
                              sale.payment_method
                            }
                          </span>
                        </td>

                        <td className="px-5 py-3.5 text-right text-xs font-semibold text-stone-800">
                          {formatMoney(
                            sale.total
                          )}
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>

              {recentSales.length > 5 && (
                <div className="border-t border-stone-100 px-5 py-3 text-center">
                  <button
                    type="button"
                    onClick={() =>
                      setShowAllRecentSales((current) => !current)
                    }
                    className="text-xs font-semibold text-stone-600 hover:text-stone-900"
                  >
                    {showAllRecentSales
                      ? "Show less ↑"
                      : `Show more ↓ (${recentSales.length - 5} more)`}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* QUICK BUSINESS SUMMARY */}

      <div className="mt-5 grid gap-5 md:grid-cols-3">
        <div className="rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)] p-5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Net position today
          </div>

          <div className="mt-2 text-2xl font-bold text-stone-950">
            {formatMoney(
              todayProfit - todayExpenses
            )}
          </div>

          <p className="mt-1 text-xs text-stone-400">
            Gross profit minus recorded expenses
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)] p-5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Products
          </div>

          <div className="mt-2 text-2xl font-bold text-stone-950">
            {products.length}
          </div>

          <p className="mt-1 text-xs text-stone-400">
            Products currently in inventory
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)] p-5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Average sale
          </div>

          <div className="mt-2 text-2xl font-bold text-stone-950">
            {formatMoney(
              transactions > 0
                ? todaySales /
                    transactions
                : 0
            )}
          </div>

          <p className="mt-1 text-xs text-stone-400">
            Average value per transaction today
          </p>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   SALES / POS
========================================================= */

function SalesPage({
  products,
  loadingProducts,
  refreshProducts,
  currentUserId,
  currentUserName,
  isOwner,
}: {
  products: Product[];
  loadingProducts: boolean;
  refreshProducts: () => Promise<void>;
  currentUserId: number;
  currentUserName: string;
  isOwner: boolean;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [payment, setPayment] = useState("Cash");

  const [processing, setProcessing] = useState(false);

  const [successMessage, setSuccessMessage] =
    useState("");

  const [errorMessage, setErrorMessage] =
    useState("");

  const categories = useMemo(() => {
    return [
      "All",
      ...Array.from(
        new Set(products.map((product) => product.category))
      ),
    ];
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      const matchesSearch =
        product.name
          .toLowerCase()
          .includes(search.toLowerCase()) ||
        product.category
          .toLowerCase()
          .includes(search.toLowerCase());

      const matchesCategory =
        category === "All" ||
        product.category === category;

      return matchesSearch && matchesCategory;
    });
  }, [products, search, category]);

  const [showAllSaleProducts, setShowAllSaleProducts] =
    useState(false);

  const visibleSaleProducts = showAllSaleProducts
    ? filteredProducts
    : filteredProducts.slice(0, 5);

  useEffect(() => {
    setShowAllSaleProducts(false);
  }, [search, category]);

  const addToCart = (product: Product) => {
    setSuccessMessage("");
    setErrorMessage("");

    const existing = cart.find(
      (item) => item.product.id === product.id
    );

    const currentQuantity = existing
      ? existing.quantity
      : 0;

    if (currentQuantity >= product.stock) {
      setErrorMessage(
        `Only ${product.stock} ${product.name} available in stock.`
      );

      return;
    }

    if (existing) {
      setCart((currentCart) =>
        currentCart.map((item) =>
          item.product.id === product.id
            ? {
                ...item,
                quantity: item.quantity + 1,
              }
            : item
        )
      );
    } else {
      setCart((currentCart) => [
        ...currentCart,
        {
          product,
          quantity: 1,
        },
      ]);
    }
  };

  const increaseQuantity = (productId: number) => {
    const item = cart.find(
      (cartItem) => cartItem.product.id === productId
    );

    if (!item) return;

    if (item.quantity >= item.product.stock) {
      setErrorMessage(
        `Only ${item.product.stock} ${item.product.name} available in stock.`
      );

      return;
    }

    setCart((currentCart) =>
      currentCart.map((cartItem) =>
        cartItem.product.id === productId
          ? {
              ...cartItem,
              quantity: cartItem.quantity + 1,
            }
          : cartItem
      )
    );
  };

  const decreaseQuantity = (productId: number) => {
    setCart((currentCart) =>
      currentCart
        .map((item) =>
          item.product.id === productId
            ? {
                ...item,
                quantity: item.quantity - 1,
              }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const removeItem = (productId: number) => {
    setCart((currentCart) =>
      currentCart.filter(
        (item) => item.product.id !== productId
      )
    );
  };

  const subtotal = cart.reduce(
    (total, item) =>
      total +
      item.product.selling_price * item.quantity,
    0
  );

  const totalItems = cart.reduce(
    (total, item) => total + item.quantity,
    0
  );

  // Is the Charge button on screen? Phones show a pinned "View sale"
  // bar whenever it is not, so the total is always in reach.
  const cartRef = useRef<HTMLElement>(null);
  const [checkoutElement, setCheckoutElement] = useState<HTMLDivElement | null>(null);
  const [checkoutVisible, setCheckoutVisible] = useState(false);

  useEffect(() => {
    if (!checkoutElement || typeof IntersectionObserver === "undefined") {
      setCheckoutVisible(false);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => setCheckoutVisible(entry.isIntersecting),
      { threshold: 0.6 }
    );

    observer.observe(checkoutElement);
    return () => observer.disconnect();
  }, [checkoutElement]);

  const cartInView = checkoutVisible;

  // Messages clear themselves after a few seconds.
  useEffect(() => {
    if (!successMessage && !errorMessage) return;

    const timer = window.setTimeout(
      () => {
        setSuccessMessage("");
        setErrorMessage("");
      },
      errorMessage ? 6000 : 4000
    );

    return () => window.clearTimeout(timer);
  }, [successMessage, errorMessage]);

  const completeSale = async () => {
    if (cart.length === 0) {
      setErrorMessage("Add at least one product to the sale.");

      return;
    }

    setProcessing(true);
    setSuccessMessage("");
    setErrorMessage("");

    try {
      const response = await fetch("/api/sales", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: currentUserId,
          paymentMethod: payment,
          items: cart.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
          })),
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Failed to complete sale"
        );
      }

      setSuccessMessage(
        `Sale #${data.sale.dailySaleNumber ?? data.sale.saleId} completed successfully. Total: GH₵${Number(
          data.sale.total
        ).toFixed(2)}`
      );

      setCart([]);

      await refreshProducts();
    } catch (error) {
      console.error(error);

      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong while completing the sale."
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className={`mx-auto max-w-[1500px] ${cart.length > 0 ? "pb-20 lg:pb-0" : ""}`}>
      <div className="mb-5 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-stone-900 sm:text-2xl">
            New sale
          </h2>

          <p className="mt-1 text-sm text-stone-500">
            Tap a product to add it. Use the cart to change quantities.
          </p>
        </div>

        <div className="hidden items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-[12.5px] text-stone-600 sm:flex">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Selling as <span className="font-semibold text-stone-900">{currentUserName}</span>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* PRODUCTS */}

        <section className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400">
              <Icon name="search" className="h-[18px] w-[18px]" />
            </span>

            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search products"
              aria-label="Search products"
              className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50 pl-10 pr-4 text-sm outline-none focus:bg-white"
            />
          </div>

          {categories.length > 2 && (
            <div className="mobile-scroll-x -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {categories.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setCategory(item)}
                  aria-pressed={category === item}
                  className={`h-9 shrink-0 rounded-full border px-3.5 text-[12.5px] font-medium ${
                    category === item
                      ? "border-stone-900 bg-stone-900 text-white"
                      : "border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:bg-stone-50"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          )}

          {loadingProducts ? (
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={index}
                  className="h-[112px] animate-pulse rounded-xl bg-stone-100"
                />
              ))}
            </div>
          ) : (
            <>
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {visibleSaleProducts.map((product) => {
                  const cartItem = cart.find(
                    (item) => item.product.id === product.id
                  );
                  const outOfStock = product.stock <= 0;
                  const lowStock =
                    !outOfStock && product.stock <= product.low_stock_level;

                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => addToCart(product)}
                      disabled={outOfStock}
                      aria-label={`Add ${product.name}, GH₵${product.selling_price.toFixed(2)}`}
                      className={`group relative flex min-h-[112px] flex-col rounded-xl border bg-white p-3 text-left hover:shadow-sm disabled:cursor-not-allowed disabled:bg-stone-50 disabled:opacity-60 ${
                        cartItem
                          ? "border-emerald-600 ring-1 ring-emerald-600"
                          : "border-stone-200 hover:border-stone-300"
                      }`}
                    >
                      {cartItem && (
                        <span
                          key={cartItem.quantity}
                          className="bump absolute right-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-emerald-700 px-1.5 text-[11px] font-semibold text-white"
                        >
                          {cartItem.quantity}
                        </span>
                      )}

                      <div className="line-clamp-2 pr-7 text-[13.5px] font-semibold leading-snug text-stone-900">
                        {product.name}
                      </div>

                      <div className="mt-0.5 truncate text-[11.5px] text-stone-500">
                        {product.category}
                      </div>

                      <div className="mt-auto flex items-end justify-between gap-2 pt-3">
                        <span className="text-[15px] font-semibold text-stone-900">
                          GH₵{product.selling_price.toFixed(2)}
                        </span>

                        <span
                          className={`shrink-0 text-[11px] font-medium ${
                            outOfStock
                              ? "text-red-600"
                              : lowStock
                                ? "text-amber-700"
                                : "text-stone-500"
                          }`}
                        >
                          {outOfStock ? "Sold out" : `${product.stock} left`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {filteredProducts.length > 5 && (
                <div className="mt-4 text-center">
                  <button
                    type="button"
                    onClick={() =>
                      setShowAllSaleProducts((current) => !current)
                    }
                    className="h-10 rounded-lg px-4 text-[12.5px] font-semibold text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                  >
                    {showAllSaleProducts
                      ? "Show fewer"
                      : `Show all products (${filteredProducts.length - 5} more)`}
                  </button>
                </div>
              )}

              {filteredProducts.length === 0 && (
                <div className="py-14 text-center">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-stone-100 text-stone-400">
                    <Icon name="search" className="h-5 w-5" />
                  </div>

                  <p className="mt-3 text-sm font-semibold text-stone-800">
                    No products found
                  </p>

                  <p className="mt-1 text-xs text-stone-500">
                    Try another name or pick a different category.
                  </p>
                </div>
              )}
            </>
          )}
        </section>

        {/* CART */}

        <section
          ref={cartRef}
          className="scroll-mt-20 flex flex-col rounded-2xl border border-stone-200 bg-white lg:sticky lg:top-24"
        >
          <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
            <div>
              <h3 className="text-[15px] font-semibold text-stone-900">
                Current sale
              </h3>

              <p className="mt-0.5 text-xs text-stone-500">
                {totalItems} {totalItems === 1 ? "item" : "items"}
              </p>
            </div>

            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="h-9 rounded-lg px-3 text-xs font-medium text-stone-500 hover:bg-red-50 hover:text-red-600"
              >
                Clear
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center px-6 py-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400">
                <Icon name="sales" className="h-6 w-6" />
              </div>

              <p className="mt-3 text-sm font-semibold text-stone-800">
                No products yet
              </p>

              <p className="mt-1 max-w-[230px] text-xs leading-5 text-stone-500">
                Tap products to add them to this sale.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-stone-100 px-5 lg:max-h-[42vh] lg:overflow-y-auto">
              {cart.map((item) => (
                <li key={item.product.id} className="pop-in py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-semibold text-stone-900">
                        {item.product.name}
                      </div>

                      <div className="mt-0.5 text-xs text-stone-500">
                        GH₵{item.product.selling_price.toFixed(2)} each
                      </div>
                    </div>

                    <span className="shrink-0 text-[14px] font-semibold text-stone-900">
                      GH₵{(item.product.selling_price * item.quantity).toFixed(2)}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between">
                    <div className="flex items-center rounded-lg border border-stone-200">
                      <button
                        type="button"
                        aria-label={`One less ${item.product.name}`}
                        onClick={() => decreaseQuantity(item.product.id)}
                        className="flex h-9 w-9 items-center justify-center rounded-l-lg text-stone-600 hover:bg-stone-100"
                      >
                        <Icon name="minus" className="h-4 w-4" />
                      </button>

                      <span className="flex h-9 min-w-10 items-center justify-center border-x border-stone-200 px-2 text-[13px] font-semibold text-stone-900">
                        {item.quantity}
                      </span>

                      <button
                        type="button"
                        aria-label={`One more ${item.product.name}`}
                        onClick={() => increaseQuantity(item.product.id)}
                        className="flex h-9 w-9 items-center justify-center rounded-r-lg text-stone-600 hover:bg-stone-100"
                      >
                        <Icon name="plus" className="h-4 w-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      aria-label={`Remove ${item.product.name}`}
                      onClick={() => removeItem(item.product.id)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Icon name="trash" className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {cart.length > 0 && (
            <div ref={setCheckoutElement} className="border-t border-stone-100 px-5 pb-5 pt-4">
              <div className="mb-2 text-xs font-medium text-stone-500">
                Payment method
              </div>

              <div className="grid grid-cols-3 gap-1 rounded-xl bg-stone-100 p-1">
                {["Cash", "MoMo", "Credit"].map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPayment(method)}
                    aria-pressed={payment === method}
                    className={`h-10 rounded-lg text-[13px] font-semibold ${
                      payment === method
                        ? "bg-white text-stone-900 shadow-sm"
                        : "text-stone-500 hover:text-stone-800"
                    }`}
                  >
                    {method}
                  </button>
                ))}
              </div>

              <div className="mb-4 mt-5 flex items-end justify-between">
                <span className="text-sm font-medium text-stone-500">Total</span>

                <span className="text-[26px] font-semibold leading-none tracking-tight text-stone-900">
                  GH₵{subtotal.toFixed(2)}
                </span>
              </div>

              <button
                type="button"
                disabled={processing}
                onClick={completeSale}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 text-[15px] font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {processing
                  ? "Completing sale..."
                  : `Charge GH₵${subtotal.toFixed(2)} · ${payment}`}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Phone: keep the total and a way to the cart always in reach */}
      {cart.length > 0 && !cartInView && (
        <div className="pop-in fixed inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom))] z-20 px-3 lg:hidden">
          <button
            type="button"
            onClick={() =>
              cartRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
            className="mx-auto flex h-14 w-full max-w-lg items-center justify-between rounded-2xl bg-emerald-700 px-4 text-white shadow-lg shadow-emerald-900/20 hover:bg-emerald-800"
          >
            <span className="flex items-center gap-2.5 text-[14px] font-semibold">
              <span
                key={totalItems}
                className="bump flex h-7 min-w-7 items-center justify-center rounded-full bg-white/20 px-2 text-[12px]"
              >
                {totalItems}
              </span>
              View sale
            </span>

            <span className="flex items-center gap-1 text-[16px] font-semibold">
              GH₵{subtotal.toFixed(2)}
              <Icon name="chevron-right" className="h-5 w-5" />
            </span>
          </button>
        </div>
      )}

      {/* Messages appear where the cashier is looking */}
      {(successMessage || errorMessage) && (
        <div
          role={errorMessage ? "alert" : "status"}
          className={`pop-in fixed inset-x-3 z-40 mx-auto max-w-md rounded-xl border px-4 py-3 shadow-lg sm:inset-x-auto sm:right-6 ${
            cart.length > 0 && !cartInView
              ? "bottom-[calc(140px+env(safe-area-inset-bottom))]"
              : "bottom-[calc(76px+env(safe-area-inset-bottom))]"
          } lg:bottom-6 ${
            errorMessage
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          <div className="flex items-start gap-3">
            <p className="flex-1 text-[13.5px] font-medium leading-5">
              {errorMessage || successMessage}
            </p>

            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => {
                setSuccessMessage("");
                setErrorMessage("");
              }}
              className="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md opacity-70 hover:bg-black/5 hover:opacity-100"
            >
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <SalesHistory isOwner={isOwner} />
    </div>
  );
}

/* =========================================================
   SALES HISTORY
========================================================= */

function SalesHistory({ isOwner }: { isOwner: boolean }) {
  const [sales, setSales] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("All");
  const [showAllSales, setShowAllSales] = useState(false);
  const [expandedSaleId, setExpandedSaleId] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<any | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState("");

  useEscapeKey(Boolean(receiptLoading || receiptError || receipt), () => {
    setReceipt(null);
    setReceiptError("");
  });
  const [isPrintingReceipt, setIsPrintingReceipt] = useState(false);

  const loadReceipt = async (saleId: number) => {
    try {
      setReceiptLoading(true);
      setReceiptError("");

      const response = await fetch(`/api/sales/${saleId}`, {
        cache: "no-store",
      });
      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to load receipt.");
      }

      setReceipt({
        ...data.sale,
        shop: data.shop ?? {
          name: "My Shop",
          receiptFooter: "Thank you for shopping with us. Please come again.",
          showStaff: true,
          showPayment: true,
          showDatetime: true,
        },
      });
    } catch (error) {
      console.error(error);
      setReceiptError(
        error instanceof Error ? error.message : "Failed to load receipt."
      );
    } finally {
      setReceiptLoading(false);
    }
  };

  const printReceipt = () => {
    if (!receipt) return;

    const items = Array.isArray(receipt.items) ? receipt.items : [];
    const shop = receipt.shop ?? {
      name: "My Shop",
      receiptFooter: "Thank you for shopping with us. Please come again.",
      showStaff: true,
      showPayment: true,
      showDatetime: true,
    };

    const escapeHtml = (value: unknown) =>
      String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const rows = items
      .map(
        (item: any) => `
          <tr>
            <td>${escapeHtml(item.product_name)}</td>
            <td class="qty">${Number(item.quantity)}</td>
            <td class="price">GH₵${Number(item.unit_price).toFixed(2)}</td>
            <td class="price">GH₵${(
              Number(item.quantity) * Number(item.unit_price)
            ).toFixed(2)}</td>
          </tr>
        `
      )
      .join("");

    /*
     * Restore the receipt print flow that previously worked on the
     * iPhone. The old implementation opened a dedicated print window
     * directly from the user's tap. This is important for iOS because
     * the print action stays associated with the user gesture instead
     * of relying on the current PWA document's print context.
     */
    const printWindow = window.open(
      "",
      "_blank",
      "width=480,height=700"
    );

    if (!printWindow) {
      setReceiptError(
        "Please allow pop-ups in your browser to print the receipt."
      );
      return;
    }

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>Receipt #${escapeHtml(receipt.daily_sale_number ?? receipt.id)}</title>
          <style>
            * { box-sizing: border-box; }

            body {
              margin: 0;
              padding: 24px;
              background: #fff;
              color: #111827;
              font-family: Arial, Helvetica, sans-serif;
            }

            .receipt {
              width: 100%;
              max-width: 420px;
              margin: 0 auto;
            }

            h1 {
              margin: 0;
              text-align: center;
              font-size: 22px;
            }

            .sub {
              margin-top: 4px;
              text-align: center;
              color: #6b7280;
              font-size: 12px;
            }

            .meta {
              margin: 18px 0;
              padding: 12px 0;
              border-top: 1px dashed #d1d5db;
              border-bottom: 1px dashed #d1d5db;
              font-size: 12px;
              line-height: 1.8;
            }

            .meta-row {
              display: flex;
              justify-content: space-between;
              gap: 16px;
            }

            table {
              width: 100%;
              border-collapse: collapse;
              font-size: 12px;
            }

            th {
              padding-bottom: 8px;
              text-align: left;
              border-bottom: 1px solid #d1d5db;
            }

            td {
              padding: 8px 0;
              border-bottom: 1px solid #f3f4f6;
              vertical-align: top;
            }

            .qty {
              text-align: center;
              width: 45px;
            }

            .price {
              text-align: right;
              white-space: nowrap;
            }

            .total {
              margin-top: 14px;
              padding-top: 12px;
              border-top: 1px dashed #d1d5db;
              display: flex;
              justify-content: space-between;
              font-size: 17px;
              font-weight: 700;
            }

            .footer {
              margin-top: 22px;
              text-align: center;
              color: #6b7280;
              font-size: 11px;
            }

            @media print {
              body {
                padding: 0;
              }

              .receipt {
                max-width: none;
              }

            }
          </style>
        </head>

        <body>
          <div class="receipt">
            <h1>${escapeHtml(shop.name)}</h1>
            <div class="sub">Sales Receipt</div>

            <div class="meta">
              <div class="meta-row">
                <strong>Receipt</strong>
                <span>#${escapeHtml(receipt.daily_sale_number ?? receipt.id)}</span>
              </div>

              <div class="meta-row">
                <strong>Ref</strong>
                <span>S-${escapeHtml(receipt.id)}</span>
              </div>

              ${
                shop.showDatetime
                  ? `<div class="meta-row">
                      <strong>Date</strong>
                      <span>${escapeHtml(
                        formatDateTime(receipt.created_at)
                      )}</span>
                    </div>`
                  : ""
              }

              ${
                shop.showStaff
                  ? `<div class="meta-row">
                      <strong>Staff</strong>
                      <span>${escapeHtml(
                        receipt.staff || "Unknown"
                      )}</span>
                    </div>`
                  : ""
              }

              ${
                shop.showPayment
                  ? `<div class="meta-row">
                      <strong>Payment</strong>
                      <span>${escapeHtml(
                        receipt.payment_method
                      )}</span>
                    </div>`
                  : ""
              }
            </div>

            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th class="qty">Qty</th>
                  <th class="price">Price</th>
                  <th class="price">Total</th>
                </tr>
              </thead>

              <tbody>${rows}</tbody>
            </table>

            <div class="total">
              <span>Total</span>
              <span>GH₵${Number(receipt.total).toFixed(2)}</span>
            </div>

            ${
              shop.receiptFooter
                ? `<div class="footer">${escapeHtml(
                    shop.receiptFooter
                  )}</div>`
                : ""
            }
          </div>


        </body>
      </html>
    `);

    printWindow.document.close();
    printWindow.focus();

    // Keep the print request in the newly opened receipt window, which is
    // the flow that previously triggered the native iPhone print sheet.
    window.setTimeout(() => {
      try {
        printWindow.print();
      } catch (error) {
        console.error("Receipt print failed:", error);
      }
    }, 250);
  };

  const loadSalesHistory = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch("/api/sales/history", {
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to load sales history.");
      }

      setSales(data.sales || []);
    } catch (error) {
      console.error(error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to load sales history."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSalesHistory();
  }, []);

  const filteredSales = useMemo(() => {
    const query = search.trim().toLowerCase();

    return sales.filter((sale) => {
      const matchesSearch =
        !query ||
        String(sale.daily_sale_number ?? sale.id).includes(query) ||
        // Receipt refs look like "S-16"; match them against the sale ID.
        (/^s-\d+$/.test(query) && String(sale.id) === query.slice(2)) ||
        String(sale.staff || "").toLowerCase().includes(query);

      const matchesPayment =
        paymentFilter === "All" ||
        sale.payment_method === paymentFilter;

      return matchesSearch && matchesPayment;
    });
  }, [sales, search, paymentFilter]);

  useEffect(() => {
    setShowAllSales(false);
  }, [search, paymentFilter]);

  const visibleSales = showAllSales
    ? filteredSales
    : filteredSales.slice(0, 5);

  const formatDateTime = (dateString: string) => {
    const date = new Date(`${dateString.replace(" ", "T")}Z`);

    return date.toLocaleString([], {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  const formatMoney = (amount: number) => formatCedis(amount);

  return (
    <>
    <section className="mt-5 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
      <div className="border-b border-stone-100 p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <h3 className="font-semibold text-stone-950">
              Sales History
            </h3>

            <p className="mt-1 text-xs text-stone-400">
              Review completed transactions recorded in the shop.
            </p>
          </div>

          <button
            type="button"
            onClick={loadSalesHistory}
            disabled={loading}
            className="rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-xs font-semibold text-stone-600 hover:bg-stone-50 disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
          {isOwner && (
            <ClearLogsButton type="sales" onCleared={loadSalesHistory} />
          )}
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search sale number, ref (S-12) or staff"
            className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm outline-none focus:bg-white sm:flex-1"
          />

          <select
            value={paymentFilter}
            onChange={(event) => setPaymentFilter(event.target.value)}
            className="h-10 rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm text-stone-600 outline-none focus:border-stone-400"
          >
            <option>All</option>
            <option>Cash</option>
            <option>MoMo</option>
            <option>Credit</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="m-5 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="text-xs font-semibold text-red-700">{error}</p>
        </div>
      )}

      {loading ? (
        <div className="p-10 text-center text-sm text-stone-400">
          Loading sales history...
        </div>
      ) : filteredSales.length === 0 ? (
        <div className="p-10 text-center">
          <p className="text-sm font-semibold text-stone-600">
            No matching sales
          </p>
          <p className="mt-1 text-xs text-stone-400">
            Completed transactions will appear here.
          </p>
        </div>
      ) : (
        <>
          {/* Phones: one card per sale, no sideways scrolling */}
          <ul className="divide-y divide-stone-100 sm:hidden">
            {visibleSales.map((sale) => {
              const expanded = expandedSaleId === sale.id;

              return (
                <li key={sale.id} className="px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold text-stone-900">
                          #{sale.daily_sale_number ?? sale.id}
                        </span>
                        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10.5px] font-medium text-stone-600">
                          {sale.payment_method}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[12px] text-stone-500">
                        {formatDateTime(sale.created_at)} · {sale.staff || "Unknown"} · {sale.item_count} {Number(sale.item_count) === 1 ? "item" : "items"}
                      </div>
                    </div>

                    <div className="shrink-0 text-[14px] font-semibold text-stone-900">
                      {formatMoney(sale.total)}
                    </div>
                  </div>

                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedSaleId(expanded ? null : sale.id)}
                      className="h-9 flex-1 rounded-lg border border-stone-200 text-[12.5px] font-medium text-stone-700 hover:bg-stone-50"
                    >
                      {expanded ? "Hide items" : "Items"}
                    </button>
                    <button
                      type="button"
                      onClick={() => loadReceipt(sale.id)}
                      className="h-9 flex-1 rounded-lg border border-stone-200 text-[12.5px] font-semibold text-stone-900 hover:bg-stone-50"
                    >
                      Receipt
                    </button>
                  </div>

                  {expanded && (
                    <div className="pop-in mt-2.5 divide-y divide-stone-100 rounded-lg bg-stone-50 px-3">
                      {sale.items?.map((item: any) => (
                        <div
                          key={`${sale.id}-${item.product_id}`}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] font-medium text-stone-800">
                              {item.product_name}
                            </div>
                            <div className="text-[11.5px] text-stone-500">
                              {item.quantity} × {formatMoney(item.unit_price)}
                            </div>
                          </div>
                          <div className="shrink-0 text-[12.5px] font-semibold text-stone-800">
                            {formatMoney(Number(item.quantity) * Number(item.unit_price))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[760px] text-left">
              <thead>
                <tr className="border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-400">
                  <th className="px-5 py-3 font-semibold">Sale</th>
                  <th className="px-5 py-3 font-semibold">Date & Time</th>
                  <th className="px-5 py-3 font-semibold">Staff</th>
                  <th className="px-5 py-3 font-semibold">Items</th>
                  <th className="px-5 py-3 font-semibold">Payment</th>
                  <th className="px-5 py-3 text-right font-semibold">Total</th>
                  <th className="px-5 py-3 text-right font-semibold">Details</th>
                </tr>
              </thead>

              <tbody>
                {visibleSales.map((sale) => {
                  const expanded = expandedSaleId === sale.id;

                  return (
                    <Fragment key={sale.id}>
                      <tr
                        className="border-b border-stone-50 last:border-0"
                      >
                        <td className="px-5 py-4 text-xs font-semibold text-stone-800">
                          #{sale.daily_sale_number ?? sale.id}
                        </td>

                        <td className="px-5 py-4 text-xs text-stone-500">
                          {formatDateTime(sale.created_at)}
                        </td>

                        <td className="px-5 py-4 text-xs font-medium text-stone-700">
                          {sale.staff || "Unknown"}
                        </td>

                        <td className="px-5 py-4 text-xs text-stone-500">
                          {sale.item_count}
                        </td>

                        <td className="px-5 py-4">
                          <span className="rounded-full bg-stone-100 px-2.5 py-1 text-[10px] font-semibold text-stone-600">
                            {sale.payment_method}
                          </span>
                        </td>

                        <td className="px-5 py-4 text-right text-xs font-bold text-stone-800">
                          {formatMoney(sale.total)}
                        </td>

                        <td className="px-5 py-4 text-right">
                          <div className="flex items-center justify-end gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSaleId(
                                  expanded ? null : sale.id
                                )
                              }
                              className="text-xs font-semibold text-stone-600 hover:text-stone-950"
                            >
                              {expanded ? "Hide" : "View"}
                            </button>

                            <button
                              type="button"
                              onClick={() => loadReceipt(sale.id)}
                              className="text-xs font-semibold text-stone-900 hover:text-stone-600"
                            >
                              Receipt
                            </button>
                          </div>
                        </td>
                      </tr>

                      {expanded && (
                        <tr>
                          <td
                            colSpan={7}
                            className="border-b border-stone-100 bg-stone-50 px-5 py-4"
                          >
                            <div className="rounded-xl border border-stone-200 bg-white p-4">
                              <div className="mb-3 flex items-center justify-between gap-3">
                                <div>
                                  <div className="text-xs font-semibold text-stone-800">
                                    Sale #{sale.daily_sale_number ?? sale.id} details
                                  </div>
                                  <div className="mt-1 text-[11px] text-stone-400">
                                    Recorded by {sale.staff || "Unknown"}
                                  </div>
                                </div>

                                <div className="flex items-center gap-3">
                                  <div className="text-sm font-bold text-stone-900">
                                    {formatMoney(sale.total)}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => loadReceipt(sale.id)}
                                    className="rounded-lg bg-emerald-700 px-3 py-2 text-[11px] font-semibold text-white hover:bg-emerald-800"
                                  >
                                    View Receipt
                                  </button>
                                </div>
                              </div>

                              <div className="divide-y divide-stone-100">
                                {sale.items?.map((item: any) => (
                                  <div
                                    key={`${sale.id}-${item.product_id}`}
                                    className="flex items-center justify-between gap-4 py-3"
                                  >
                                    <div>
                                      <div className="text-xs font-semibold text-stone-700">
                                        {item.product_name}
                                      </div>
                                      <div className="mt-0.5 text-[11px] text-stone-400">
                                        {item.quantity} × {formatMoney(item.unit_price)}
                                      </div>
                                    </div>

                                    <div className="text-xs font-semibold text-stone-700">
                                      {formatMoney(
                                        Number(item.quantity) *
                                          Number(item.unit_price)
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredSales.length > 5 && (
            <div className="flex flex-col items-center justify-between gap-3 border-t border-stone-100 bg-stone-50 px-5 py-3 sm:flex-row">
              <p className="text-xs text-stone-400">
                {showAllSales
                  ? `Showing all ${filteredSales.length} matching sales`
                  : `Showing the 5 most recent of ${filteredSales.length} matching sales`}
              </p>

              <button
                type="button"
                onClick={() => setShowAllSales((current) => !current)}
                className="text-xs font-semibold text-stone-600 hover:text-stone-950"
              >
                {showAllSales
                  ? "Show less ↑"
                  : `Show more ↓ (${filteredSales.length - 5} more)`}
              </button>
            </div>
          )}
        </>
      )}
    </section>

    {(receiptLoading || receiptError || receipt) && (
      <div className="modal-overlay fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4">
        <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
            <div>
              <h3 className="text-sm font-bold text-stone-950">Receipt</h3>
              <p className="mt-0.5 text-[11px] text-stone-400">
                Preview and print the completed sale.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setReceipt(null);
                setReceiptError("");
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-50 hover:text-stone-700"
            >
              ×
            </button>
          </div>

          {receiptLoading ? (
            <div className="p-10 text-center text-sm text-stone-400">
              Loading receipt...
            </div>
          ) : receiptError ? (
            <div className="p-5">
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-700">
                {receiptError}
              </div>
            </div>
          ) : receipt ? (
            <div className="max-h-[75vh] overflow-y-auto p-5">
              <div className="rounded-xl border border-stone-200 bg-white p-5">
                <div className="text-center">
                  <div className="text-xl font-bold text-stone-950">
                    {receipt.shop?.name || "My Shop"}
                  </div>
                  <div className="mt-1 text-[11px] text-stone-400">Sales Receipt</div>
                </div>

                <div className="my-4 border-y border-dashed border-stone-200 py-3 text-xs">
                  <div className="flex justify-between gap-4 py-1">
                    <span className="text-stone-400">Receipt</span>
                    <span className="font-semibold text-stone-700">#{receipt.daily_sale_number ?? receipt.id}</span>
                  </div>

                  <div className="flex justify-between gap-4 py-1">
                    <span className="text-stone-400">Ref</span>
                    <span className="font-semibold text-stone-700">S-{receipt.id}</span>
                  </div>

                  {receipt.shop?.showDatetime !== false && (
                    <div className="flex justify-between gap-4 py-1">
                      <span className="text-stone-400">Date</span>
                      <span className="text-right font-medium text-stone-700">
                        {formatDateTime(receipt.created_at)}
                      </span>
                    </div>
                  )}

                  {receipt.shop?.showStaff !== false && (
                    <div className="flex justify-between gap-4 py-1">
                      <span className="text-stone-400">Staff</span>
                      <span className="font-medium text-stone-700">
                        {receipt.staff || "Unknown"}
                      </span>
                    </div>
                  )}

                  {receipt.shop?.showPayment !== false && (
                    <div className="flex justify-between gap-4 py-1">
                      <span className="text-stone-400">Payment</span>
                      <span className="font-medium text-stone-700">
                        {receipt.payment_method}
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  {receipt.items?.map((item: any) => (
                    <div
                      key={`${receipt.id}-${item.product_id}`}
                      className="flex items-start justify-between gap-4 border-b border-stone-100 pb-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-stone-700">
                          {item.product_name}
                        </div>
                        <div className="mt-1 text-[11px] text-stone-400">
                          {item.quantity} × {formatMoney(item.unit_price)}
                        </div>
                      </div>
                      <div className="shrink-0 text-xs font-semibold text-stone-700">
                        {formatMoney(
                          Number(item.quantity) * Number(item.unit_price)
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex items-center justify-between">
                  <span className="text-sm font-bold text-stone-800">Total</span>
                  <span className="text-xl font-bold text-stone-950">
                    {formatMoney(receipt.total)}
                  </span>
                </div>

                {receipt.shop?.receiptFooter && (
                  <div className="mt-5 text-center text-[11px] leading-5 text-stone-400">
                    {receipt.shop.receiptFooter}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={printReceipt}
                className="mt-4 w-full rounded-xl bg-emerald-700 py-3 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Print Receipt
              </button>
            </div>
          ) : null}
        </div>
      </div>
    )}
      {receipt && (
        <div className="shop-print-root" aria-hidden="true">
          <div className="print-receipt">
            <div style={{ textAlign: "center" }}>
              <h1 style={{ margin: 0, fontSize: "22px" }}>
                {receipt.shop?.name || "My Shop"}
              </h1>
              <div style={{ marginTop: "4px", color: "#6b7280", fontSize: "12px" }}>
                Sales Receipt
              </div>
            </div>

            <div
              style={{
                margin: "18px 0",
                padding: "12px 0",
                borderTop: "1px dashed #d1d5db",
                borderBottom: "1px dashed #d1d5db",
                fontSize: "12px",
                lineHeight: 1.8,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                <strong>Receipt</strong>
                <span>#{receipt.daily_sale_number ?? receipt.id}</span>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                <strong>Ref</strong>
                <span>S-{receipt.id}</span>
              </div>

              {receipt.shop?.showDatetime !== false && (
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <strong>Date</strong>
                  <span>{formatDateTime(receipt.created_at)}</span>
                </div>
              )}

              {receipt.shop?.showStaff !== false && (
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <strong>Staff</strong>
                  <span>{receipt.staff || "Unknown"}</span>
                </div>
              )}

              {receipt.shop?.showPayment !== false && (
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <strong>Payment</strong>
                  <span>{receipt.payment_method}</span>
                </div>
              )}
            </div>

            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="print-qty">Qty</th>
                  <th className="print-price">Price</th>
                  <th className="print-price">Total</th>
                </tr>
              </thead>
              <tbody>
                {(Array.isArray(receipt.items) ? receipt.items : []).map(
                  (item: any, index: number) => (
                    <tr key={`${item.product_id}-${index}`}>
                      <td>{item.product_name}</td>
                      <td className="print-qty">{Number(item.quantity)}</td>
                      <td className="print-price">
                        GH₵{Number(item.unit_price).toFixed(2)}
                      </td>
                      <td className="print-price">
                        GH₵{(
                          Number(item.quantity) *
                          Number(item.unit_price)
                        ).toFixed(2)}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>

            <div
              style={{
                marginTop: "14px",
                paddingTop: "12px",
                borderTop: "1px dashed #d1d5db",
                display: "flex",
                justifyContent: "space-between",
                fontSize: "17px",
                fontWeight: 700,
              }}
            >
              <span>Total</span>
              <span>GH₵{Number(receipt.total).toFixed(2)}</span>
            </div>

            {receipt.shop?.receiptFooter && (
              <div
                style={{
                  marginTop: "22px",
                  textAlign: "center",
                  color: "#6b7280",
                  fontSize: "11px",
                }}
              >
                {receipt.shop.receiptFooter}
              </div>
            )}
          </div>
        </div>
      )}

    </>
  );
}

/* =========================================================
   INVENTORY
========================================================= */



type StockMovement = {
  id: number;
  product_id: number;
  product_name: string;
  product_category: string;
  user_id: number | null;
  staff_name: string;
  staff_role: string | null;
  type: string;
  quantity: number;
  signed_quantity: number;
  reference_id: number | null;
  note: string | null;
  created_at: string;
};

function StockMovementHistory({ isOwner }: { isOwner: boolean }) {
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("ALL");
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadMovements = async () => {
    setError("");
    try {
      const params = new URLSearchParams({
        limit: "500",
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(type !== "ALL" ? { type } : {}),
      });
      const response = await fetch(`/api/inventory/movements?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to load stock movements.");
      }
      setMovements(data.movements || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load stock movements.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowAll(false);
      loadMovements();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search, type]);

  const visibleMovements = showAll ? movements : movements.slice(0, 5);

  const movementLabel = (movementType: string) => {
    switch (movementType) {
      case "INITIAL_STOCK": return "Initial stock";
      case "RECEIVED": return "Received";
      case "SALE": return "Sale";
      case "ADJUSTMENT_IN": return "Stock added";
      case "ADJUSTMENT_OUT": return "Stock removed";
      default: return movementType.replaceAll("_", " ");
    }
  };

  const movementClass = (movementType: string) =>
    movementType === "SALE" || movementType === "ADJUSTMENT_OUT"
      ? "bg-rose-50 text-rose-700"
      : "bg-emerald-50 text-emerald-700";

  return (
    <section className="mt-6 rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)] shadow-sm">
      <div className="border-b border-stone-100 px-5 py-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-stone-950">Stock Movement History</h2>
            <p className="mt-1 text-xs text-stone-400">
              Track received, sold, damaged, lost, and corrected stock.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setRefreshing(true);
              loadMovements();
            }}
            disabled={refreshing}
            className="rounded-lg border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 disabled:opacity-50"
          >
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
          {isOwner && <ClearLogsButton type="stock" onCleared={loadMovements} />}
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_220px]">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search product, staff, note, or reference..."
            className="w-full rounded-lg border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-stone-400"
          />
          <select
            value={type}
            onChange={(event) => setType(event.target.value)}
            className="rounded-lg border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-stone-400"
          >
            <option value="ALL">All movements</option>
            <option value="RECEIVED">Received</option>
            <option value="SALE">Sales</option>
            <option value="ADJUSTMENT_IN">Stock added</option>
            <option value="ADJUSTMENT_OUT">Stock removed</option>
            <option value="INITIAL_STOCK">Initial stock</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="mx-5 mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-sm text-stone-400">Loading stock movements...</div>
      ) : movements.length === 0 ? (
        <div className="p-10 text-center">
          <p className="text-sm font-semibold text-stone-600">No stock movements found</p>
          <p className="mt-1 text-xs text-stone-400">Stock activity will appear here as products are received, sold, or adjusted.</p>
        </div>
      ) : (
        <>
          {/* Phones: one card per movement */}
          <ul className="divide-y divide-stone-100 sm:hidden">
            {visibleMovements.map((movement) => (
              <li key={movement.id} className="px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-semibold text-stone-900">
                      {movement.product_name}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${movementClass(movement.type)}`}>
                        {movementLabel(movement.type)}
                      </span>
                      <span className="text-[11.5px] text-stone-500">
                        {movement.staff_name} · {movement.created_at}
                      </span>
                    </div>
                  </div>

                  <div className={`shrink-0 text-[15px] font-semibold ${movement.signed_quantity < 0 ? "text-rose-600" : "text-emerald-700"}`}>
                    {movement.signed_quantity > 0 ? "+" : ""}{movement.signed_quantity}
                  </div>
                </div>

                {(movement.note || (movement.reference_id && movement.type === "SALE")) && (
                  <p className="mt-1.5 text-[12px] leading-5 text-stone-600">
                    {movement.note}
                    {movement.reference_id && movement.type === "SALE" && (
                      <span className="text-stone-400"> · Sale S-{movement.reference_id}</span>
                    )}
                  </p>
                )}
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto sm:block">
            <table className="min-w-[850px] w-full text-left">
              <thead className="border-b border-stone-100 bg-stone-50/70">
                <tr className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                  <th className="px-5 py-3">Date / Time</th>
                  <th className="px-5 py-3">Product</th>
                  <th className="px-5 py-3">Movement</th>
                  <th className="px-5 py-3">Quantity</th>
                  <th className="px-5 py-3">Staff</th>
                  <th className="px-5 py-3">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {visibleMovements.map((movement) => (
                  <tr key={movement.id} className="text-sm text-stone-600">
                    <td className="whitespace-nowrap px-5 py-4 text-xs text-stone-500">
                      {movement.created_at}
                    </td>
                    <td className="px-5 py-4">
                      <div className="font-semibold text-stone-800">{movement.product_name}</div>
                      <div className="mt-0.5 text-[11px] text-stone-400">{movement.product_category}</div>
                    </td>
                    <td className="px-5 py-4">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${movementClass(movement.type)}`}>
                        {movementLabel(movement.type)}
                      </span>
                    </td>
                    <td className={`px-5 py-4 font-semibold ${movement.signed_quantity < 0 ? "text-rose-600" : "text-emerald-600"}`}>
                      {movement.signed_quantity > 0 ? "+" : ""}{movement.signed_quantity}
                    </td>
                    <td className="px-5 py-4">
                      <div className="font-medium text-stone-700">{movement.staff_name}</div>
                      {movement.staff_role && <div className="text-[11px] text-stone-400">{movement.staff_role}</div>}
                    </td>
                    <td className="max-w-[260px] px-5 py-4 text-xs text-stone-500">
                      <div className="truncate">{movement.note || "—"}</div>
                      {movement.reference_id && movement.type === "SALE" && (
                        <div className="mt-1 text-[11px] text-stone-400">Sale S-{movement.reference_id}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {movements.length > 5 && (
            <div className="border-t border-stone-100 px-5 py-3 text-center">
              <button
                type="button"
                onClick={() => setShowAll((current) => !current)}
                className="text-xs font-semibold text-stone-600 hover:text-stone-900"
              >
                {showAll ? "Show less ↑" : `Show more ↓ (${movements.length - 5} more)`}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function InventoryPage({
  products,
  loadingProducts,
  currentUserId,
  isOwner,
}: {
  products: Product[];
  loadingProducts: boolean;
  currentUserId: number;
  isOwner: boolean;
}) {
  const [search, setSearch] = useState("");
  const [showAllInventory, setShowAllInventory] = useState(false);

  const [showAdd, setShowAdd] =
    useState(false);

  const [showReceive, setShowReceive] =
    useState(false);

  const [showAdjust, setShowAdjust] =
    useState(false);
  const [showImport, setShowImport] = useState(false);

  useEscapeKey(showAdd || showReceive || showAdjust || showImport, () => {
    setShowAdd(false);
    setShowReceive(false);
    setShowAdjust(false);
    setShowImport(false);
  });
  const [importing, setImporting] = useState(false);

  const [adjusting, setAdjusting] =
    useState(false);

  const [selectedProduct, setSelectedProduct] =
    useState<Product | null>(null);

  const [refreshing, setRefreshing] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [error, setError] =
    useState("");

  const [form, setForm] = useState({
    name: "",
    category: "Food",
    buyingPrice: "",
    sellingPrice: "",
    stock: "",
    lowStockLevel: "5",
  });

  const [receiveForm, setReceiveForm] =
    useState({
      quantity: "",
      buyingPrice: "",
      sellingPrice: "",
      note: "",
    });

  const [adjustForm, setAdjustForm] =
    useState({
      adjustmentType: "DECREASE",
      quantity: "",
      reason: "Damaged stock",
      customReason: "",
      note: "",
    });

  const categories = [
    "Food",
    "Beverages",
    "Groceries",
    "Household",
    "Personal Care",
    "Other",
  ];

  const filteredProducts =
    products.filter((product) => {
      const query =
        search.toLowerCase();

      return (
        product.name
          .toLowerCase()
          .includes(query) ||
        product.category
          .toLowerCase()
          .includes(query)
      );
    });

  const visibleProducts = showAllInventory
    ? filteredProducts
    : filteredProducts.slice(0, 5);

  const importExcel = async (file: File) => {
    setError("");
    setMessage("");
    setImporting(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error("The Excel file does not contain a worksheet.");
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      if (!rows.length) throw new Error("The Excel sheet is empty.");

      // Header names are matched loosely, so "Buying Price (GH₵)",
      // "buying_price" and "Buying price" all work.
      const normalizeKey = (key: string) =>
        key
          .toLowerCase()
          .replace(/\(.*?\)/g, " ")
          .replace(/gh₵|ghs|ghc|₵/g, " ")
          .replace(/[_-]+/g, " ")
          .replace(/\s+/g, " ")
          .trim();

      // Blank cells are sent as null so the server can reject them,
      // instead of silently saving a price or stock of 0.
      const toNumber = (value: unknown) => {
        if (value === null || value === undefined) return null;
        const text = String(value).replace(/,|gh₵|ghs|₵/gi, "").trim();
        if (!text) return null;
        const number = Number(text);
        return Number.isFinite(number) ? number : String(value);
      };

      const normalizedRows = rows.map((row) => {
        const find = (...keys: string[]) => {
          const entry = Object.entries(row).find(([key]) => keys.includes(normalizeKey(key)));
          return entry?.[1] ?? "";
        };
        const excelRow = (row as { __rowNum__?: number }).__rowNum__;
        return {
          row: typeof excelRow === "number" ? excelRow + 1 : undefined,
          name: String(find("name", "product name", "product")).trim(),
          category: String(find("category", "type")).trim() || "Other",
          buyingPrice: toNumber(find("buying price", "buy price", "cost price", "cost")),
          sellingPrice: toNumber(find("selling price", "sell price", "price")),
          stock: toNumber(find("current stock", "stock", "quantity", "qty")),
          lowStockLevel: toNumber(find("low stock level", "low stock", "minimum stock")),
        };
      }).filter((row) => row.name);

      if (!normalizedRows.length) throw new Error("No valid product rows were found. Include a Name/Product Name column.");

      const response = await fetch("/api/inventory/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: normalizedRows }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "Excel import failed.");
      setMessage(data.message || `${data.imported} products imported.`);
      setShowImport(false);
      window.setTimeout(() => window.location.reload(), 700);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Excel import failed.");
    } finally {
      setImporting(false);
    }
  };

  const refreshPage = async () => {
    setRefreshing(true);

    try {
      window.location.reload();
    } finally {
      setRefreshing(false);
    }
  };

  const addProduct = async () => {
    setMessage("");
    setError("");

    if (!form.name.trim()) {
      setError(
        "Please enter a product name."
      );
      return;
    }

    if (!form.buyingPrice) {
      setError(
        "Please enter the buying price."
      );
      return;
    }

    if (!form.sellingPrice) {
      setError(
        "Please enter the selling price."
      );
      return;
    }

    try {
      const response = await fetch(
        "/api/inventory",
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            action: "add",
            userId: currentUserId,
            name: form.name,
            category: form.category,
            buyingPrice:
              Number(form.buyingPrice),
            sellingPrice:
              Number(form.sellingPrice),
            stock:
              Number(form.stock) || 0,
            lowStockLevel:
              Number(form.lowStockLevel) ||
              5,
          }),
        }
      );

      const data =
        await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error ||
            "Failed to add product."
        );
      }

      setMessage(
        `${form.name} has been added successfully.`
      );

      setForm({
        name: "",
        category: "Food",
        buyingPrice: "",
        sellingPrice: "",
        stock: "",
        lowStockLevel: "5",
      });

      setShowAdd(false);

      setTimeout(() => {
        window.location.reload();
      }, 700);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Failed to add product."
      );
    }
  };

  const receiveStock = async () => {
    if (!selectedProduct) {
      return;
    }

    setMessage("");
    setError("");

    const quantity =
      Number(receiveForm.quantity);

    if (!quantity || quantity <= 0) {
      setError(
        "Enter a valid stock quantity."
      );
      return;
    }

    try {
      const response = await fetch(
        "/api/inventory",
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            action: "receive",
            userId: currentUserId,
            productId:
              selectedProduct.id,
            quantity,
            // Only the owner can change prices; staff send none.
            buyingPrice:
              isOwner && receiveForm.buyingPrice
                ? Number(
                    receiveForm.buyingPrice
                  )
                : undefined,
            sellingPrice:
              isOwner && receiveForm.sellingPrice
                ? Number(
                    receiveForm.sellingPrice
                  )
                : undefined,
            note:
              receiveForm.note ||
              `Received ${quantity} units`,
          }),
        }
      );

      const data =
        await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error ||
            "Failed to receive stock."
        );
      }

      setMessage(
        `${quantity} units of ${selectedProduct.name} received. Stock is now ${data.newStock}.`
      );

      setShowReceive(false);
      setSelectedProduct(null);

      setReceiveForm({
        quantity: "",
        buyingPrice: "",
        sellingPrice: "",
        note: "",
      });

      setTimeout(() => {
        window.location.reload();
      }, 700);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Failed to receive stock."
      );
    }
  };

  const openReceive = (
    product: Product
  ) => {
    setSelectedProduct(product);

    setReceiveForm({
      quantity: "",
      buyingPrice:
        product.buying_price.toString(),
      sellingPrice:
        product.selling_price.toString(),
      note: "",
    });

    setShowReceive(true);
  };

  const openAdjust = (
    product: Product
  ) => {
    setSelectedProduct(product);
    setAdjustForm({
      adjustmentType: "DECREASE",
      quantity: "",
      reason: "Damaged stock",
      customReason: "",
      note: "",
    });
    setError("");
    setMessage("");
    setShowAdjust(true);
  };

  const adjustStock = async () => {
    if (!selectedProduct) return;

    const quantity = Number(adjustForm.quantity);

    if (!Number.isInteger(quantity) || quantity <= 0) {
      setError("Enter a whole number greater than zero.");
      return;
    }

    const finalReason =
      adjustForm.reason === ADJUST_OTHER
        ? adjustForm.customReason.trim()
        : adjustForm.reason.trim();

    if (!finalReason) {
      setError(
        adjustForm.reason === ADJUST_OTHER
          ? "Type the reason for this adjustment."
          : "Select a reason for the adjustment."
      );
      return;
    }

    if (finalReason.length < 3 || finalReason.toLowerCase() === "other") {
      setError("Please type a short explanation for this adjustment.");
      return;
    }

    if (
      adjustForm.adjustmentType === "DECREASE" &&
      quantity > selectedProduct.stock
    ) {
      setError(
        `You cannot reduce ${selectedProduct.name} by ${quantity}. Current stock is ${selectedProduct.stock}.`
      );
      return;
    }

    setAdjusting(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/inventory", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "adjust",
          productId: selectedProduct.id,
          quantity,
          adjustmentType: adjustForm.adjustmentType,
          reason: finalReason,
          note: adjustForm.note.trim(),
          userId: currentUserId,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to adjust stock.");
      }

      setMessage(
        `${selectedProduct.name} stock adjusted from ${data.oldStock} to ${data.newStock}.`
      );
      setShowAdjust(false);
      setSelectedProduct(null);
      setAdjustForm({
        adjustmentType: "DECREASE",
        quantity: "",
        reason: "Damaged stock",
      customReason: "",
        note: "",
      });

      await refreshPage();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to adjust stock."
      );
    } finally {
      setAdjusting(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      {/* HEADER */}

      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-stone-950">
            Inventory
          </h2>

          <p className="mt-1 text-sm text-stone-500">
            Manage products, prices and available
            stock.
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          {isOwner && (
            <button
              type="button"
              onClick={() => setShowImport(true)}
              className="min-h-11 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 shadow-sm transition hover:bg-white"
            >
              Import Excel
            </button>
          )}
          <button
            onClick={() => {
              setError("");
              setMessage("");
              setShowAdd(true);
            }}
            className="liquid-button min-h-11 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
          >
            + Add Product
          </button>
        </div>
      </div>

      {/* MESSAGES */}

      {message && (
        <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="text-sm font-semibold text-emerald-700">
            {message}
          </div>
        </div>
      )}

      {error && (
        <div className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4">
          <div className="text-sm font-semibold text-red-700">
            {error}
          </div>
        </div>
      )}

      {/* SUMMARY */}

      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          title="Products"
          value={products.length.toString()}
          detail="Products in inventory"
          icon="▤"
        />

        <StatCard
          title="Low Stock"
          value={products
            .filter(
              (product) =>
                product.stock <=
                product.low_stock_level
            )
            .length.toString()}
          detail="Need attention"
          icon="!"
          warning
        />

        <StatCard
          title="Inventory Value"
          value={`GH₵${products
            .reduce(
              (total, product) =>
                total +
                product.buying_price *
                  product.stock,
              0
            )
            .toFixed(2)}`}
          detail="Based on buying prices"
          icon="₵"
        />
      </div>

      {/* SEARCH */}

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
        <div className="flex flex-col gap-3 border-b border-stone-100 p-4 sm:flex-row sm:p-5">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400">
              <Icon name="search" className="h-[18px] w-[18px]" />
            </span>

            <input
              type="text"
              value={search}
              onChange={(event) =>
                setSearch(
                  event.target.value
                )
              }
              placeholder="Search products..."
              className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50 pl-10 pr-4 text-[16px] sm:text-sm outline-none focus:border-stone-400 focus:bg-white"
            />
          </div>

          <button
            onClick={refreshPage}
            className="min-h-11 rounded-xl border border-stone-200 px-4 text-sm font-medium text-stone-600 transition hover:bg-stone-50"
          >
            {refreshing
              ? "Refreshing..."
              : "Refresh"}
          </button>
        </div>

        {loadingProducts ? (
          <div className="p-10 text-center text-sm text-stone-400">
            Loading inventory...
          </div>
        ) : (
          <>
            {/* Desktop inventory table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[950px] text-left">
                <thead>
                  <tr className="border-b border-stone-100">
                    {[
                      "Product",
                      "Category",
                      "Buying Price",
                      "Selling Price",
                      "Stock",
                      "Stock Value",
                      "Status",
                      "Action",
                    ].map((header) => (
                      <th
                        key={header}
                        className="px-5 py-4 text-[10px] font-bold uppercase tracking-wider text-stone-400"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {visibleProducts.map((product) => {
                    const low = product.stock <= product.low_stock_level;

                    return (
                      <tr
                        key={product.id}
                        className="border-b border-stone-50 last:border-0 transition-colors hover:bg-stone-50/70"
                      >
                        <td className="px-5 py-4">
                          <div className="font-semibold text-stone-800">
                            {product.name}
                          </div>
                          <div className="mt-1 text-[10px] text-stone-400">
                            ID #{product.id}
                          </div>
                        </td>
                        <td className="px-5 py-4 text-sm text-stone-500">
                          {product.category}
                        </td>
                        <td className="px-5 py-4 text-sm text-stone-600">
                          GH₵{product.buying_price.toFixed(2)}
                        </td>
                        <td className="px-5 py-4 text-sm font-semibold text-stone-700">
                          GH₵{product.selling_price.toFixed(2)}
                        </td>
                        <td className="px-5 py-4">
                          <span className={`font-semibold ${low ? "text-red-600" : "text-stone-700"}`}>
                            {product.stock}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-sm text-stone-600">
                          GH₵{(product.buying_price * product.stock).toFixed(2)}
                        </td>
                        <td className="px-5 py-4">
                          <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${low ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-600"}`}>
                            {low ? "Low Stock" : "Good"}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => openReceive(product)}
                              className="rounded-lg bg-emerald-700 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-emerald-800"
                            >
                              Receive
                            </button>
                            <button
                              type="button"
                              onClick={() => openAdjust(product)}
                              className="rounded-lg border border-stone-200 px-3 py-2 text-[11px] font-semibold text-stone-600 transition hover:bg-stone-50"
                            >
                              Adjust
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile inventory cards */}
            <div className="divide-y divide-stone-100 md:hidden">
              {visibleProducts.map((product) => {
                const low = product.stock <= product.low_stock_level;
                const stockValue = product.buying_price * product.stock;

                return (
                  <article key={product.id} className="p-4 active:bg-stone-50/70">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-stone-900">
                          {product.name}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-stone-400">
                          <span>{product.category}</span>
                          <span aria-hidden="true">•</span>
                          <span>ID #{product.id}</span>
                        </div>
                      </div>

                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${low ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-600"}`}>
                        {low ? "Low Stock" : "Good"}
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-stone-50/80 p-3">
                      <div>
                        <div className="text-[10px] font-medium uppercase tracking-wide text-stone-400">
                          Buying
                        </div>
                        <div className="mt-1 text-sm font-semibold text-stone-700">
                          GH₵{product.buying_price.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-medium uppercase tracking-wide text-stone-400">
                          Selling
                        </div>
                        <div className="mt-1 text-sm font-semibold text-stone-800">
                          GH₵{product.selling_price.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-medium uppercase tracking-wide text-stone-400">
                          Stock
                        </div>
                        <div className={`mt-1 text-sm font-bold ${low ? "text-red-600" : "text-stone-800"}`}>
                          {product.stock} units
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-medium uppercase tracking-wide text-stone-400">
                          Stock value
                        </div>
                        <div className="mt-1 text-sm font-semibold text-stone-700">
                          GH₵{stockValue.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openReceive(product)}
                        className="min-h-11 rounded-xl bg-emerald-700 px-3 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition active:scale-[0.99]"
                      >
                        Receive stock
                      </button>
                      <button
                        type="button"
                        onClick={() => openAdjust(product)}
                        className="min-h-11 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs font-semibold text-stone-700 transition active:bg-stone-50"
                      >
                        Adjust stock
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {filteredProducts.length > 5 && (
              <div className="border-t border-stone-100 px-4 py-3 text-center sm:px-5">
                <button
                  type="button"
                  onClick={() => setShowAllInventory((current) => !current)}
                  className="min-h-10 px-3 text-xs font-semibold text-stone-600 transition hover:text-stone-900"
                >
                  {showAllInventory
                    ? "Show less ↑"
                    : `Show more ↓ (${filteredProducts.length - 5} more)`}
                </button>
              </div>
            )}

            {filteredProducts.length === 0 && (
              <div className="p-10 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-stone-100 text-stone-400">
                  <Icon name="search" className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-semibold text-stone-600">
                  No products found
                </p>
                <p className="mt-1 text-xs text-stone-400">
                  Try another search term.
                </p>
              </div>
            )}
          </>
        )}
      </section>

      <StockMovementHistory isOwner={isOwner} />

      {showImport && isOwner && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-end justify-center bg-stone-950/40 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-lg rounded-t-[24px] bg-white shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-stone-100 p-5"><div><h3 className="font-semibold text-stone-950">Import Excel inventory</h3><p className="mt-1 text-xs text-stone-400">Use columns such as Name, Category, Buying Price, Selling Price, Stock and Low Stock Level.</p></div><button type="button" onClick={() => setShowImport(false)} className="text-stone-400 hover:text-stone-900"><Icon name="close" className="h-5 w-5" /></button></div>
            <div className="space-y-4 p-5">
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4 text-xs leading-5 text-stone-500">Existing products with the same name are updated. New products are created. Stock changes are recorded in stock movement history.</div>
              <label className="flex min-h-28 cursor-pointer items-center justify-center rounded-2xl border-2 border-dashed border-stone-200 bg-stone-50 px-5 text-center transition hover:border-stone-400 hover:bg-white">
                <input type="file" accept=".xlsx,.xls,.csv" className="hidden" disabled={importing} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importExcel(file); event.currentTarget.value = ""; }} />
                <span className="text-sm font-semibold text-stone-700">{importing ? "Importing..." : "Choose Excel file"}</span>
              </label>
              <button type="button" onClick={() => setShowImport(false)} className="w-full rounded-xl border border-stone-200 px-4 py-3 text-sm font-semibold text-stone-600">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* ADD PRODUCT MODAL */}

      {showAdd && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-end justify-center bg-stone-950/40 p-0 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[24px] bg-white shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-stone-100 p-5">
              <div>
                <h3 className="font-semibold text-stone-950">
                  Add Product
                </h3>

                <p className="mt-1 text-xs text-stone-400">
                  Add a new product to inventory.
                </p>
              </div>

              <button
                onClick={() =>
                  setShowAdd(false)
                }
                className="text-stone-400 hover:text-stone-900"
              ><Icon name="close" className="h-5 w-5" /></button>
            </div>

            <div className="space-y-4 p-5">
              <FormField
                label="Product name"
                value={form.name}
                onChange={(value) =>
                  setForm({
                    ...form,
                    name: value,
                  })
                }
                placeholder="e.g. Fan Milk"
              />

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-stone-600">
                  Category
                </label>

                <select
                  value={form.category}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      category:
                        event.target.value,
                    })
                  }
                  className="h-11 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm outline-none focus:border-stone-400"
                >
                  {categories.map(
                    (category) => (
                      <option
                        key={category}
                      >
                        {category}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 gap-3">
                <FormField
                  label="Buying price"
                  value={form.buyingPrice}
                  onChange={(value) =>
                    setForm({
                      ...form,
                      buyingPrice:
                        value,
                    })
                  }
                  placeholder="0.00"
                  type="number"
                />

                <FormField
                  label="Selling price"
                  value={form.sellingPrice}
                  onChange={(value) =>
                    setForm({
                      ...form,
                      sellingPrice:
                        value,
                    })
                  }
                  placeholder="0.00"
                  type="number"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 gap-3">
                <FormField
                  label="Initial stock"
                  value={form.stock}
                  onChange={(value) =>
                    setForm({
                      ...form,
                      stock: value,
                    })
                  }
                  placeholder="0"
                  type="number"
                />

                <FormField
                  label="Low stock level"
                  value={
                    form.lowStockLevel
                  }
                  onChange={(value) =>
                    setForm({
                      ...form,
                      lowStockLevel:
                        value,
                    })
                  }
                  placeholder="5"
                  type="number"
                />
              </div>
            </div>

            <div className="flex gap-3 border-t border-stone-100 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:justify-end sm:p-5">
              <button
                onClick={() =>
                  setShowAdd(false)
                }
                className="min-h-11 flex-1 rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-semibold text-stone-600 sm:flex-none"
              >
                Cancel
              </button>

              <button
                onClick={addProduct}
                className="liquid-button min-h-11 flex-1 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 sm:flex-none"
              >
                Add Product
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RECEIVE STOCK MODAL */}

      {showReceive &&
        selectedProduct && (
          <div className="modal-overlay fixed inset-0 z-50 flex items-end justify-center bg-stone-950/40 p-0 sm:items-center sm:p-4">
            <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[24px] bg-white shadow-2xl sm:rounded-2xl">
              <div className="flex items-center justify-between border-b border-stone-100 p-5">
                <div>
                  <h3 className="font-semibold text-stone-950">
                    Receive Stock
                  </h3>

                  <p className="mt-1 text-xs text-stone-400">
                    {selectedProduct.name}
                    {" · "}
                    Current stock:{" "}
                    {selectedProduct.stock}
                  </p>
                </div>

                <button
                  onClick={() => {
                    setShowReceive(
                      false
                    );
                    setSelectedProduct(
                      null
                    );
                  }}
                  className="text-stone-400 hover:text-stone-900"
                ><Icon name="close" className="h-5 w-5" /></button>
              </div>

              <div className="space-y-4 p-5">
                <FormField
                  label="Quantity received"
                  value={
                    receiveForm.quantity
                  }
                  onChange={(value) =>
                    setReceiveForm({
                      ...receiveForm,
                      quantity: value,
                    })
                  }
                  placeholder="e.g. 20"
                  type="number"
                />

                {isOwner ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 gap-3">
                    <FormField
                      label="Buying price"
                      value={
                        receiveForm.buyingPrice
                      }
                      onChange={(value) =>
                        setReceiveForm({
                          ...receiveForm,
                          buyingPrice:
                            value,
                        })
                      }
                      placeholder="25.00"
                      type="number"
                    />

                    <FormField
                      label="Selling price"
                      value={
                        receiveForm.sellingPrice
                      }
                      onChange={(value) =>
                        setReceiveForm({
                          ...receiveForm,
                          sellingPrice:
                            value,
                        })
                      }
                      placeholder="30.00"
                      type="number"
                    />
                  </div>
                ) : (
                  <div className="rounded-xl border border-stone-200 bg-stone-50/80 p-3.5">
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <div className="text-[11px] font-semibold text-stone-500">
                          Buying price
                        </div>
                        <div className="mt-0.5 font-semibold text-stone-800">
                          GH₵{Number(selectedProduct.buying_price).toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-semibold text-stone-500">
                          Selling price
                        </div>
                        <div className="mt-0.5 font-semibold text-stone-800">
                          GH₵{Number(selectedProduct.selling_price).toFixed(2)}
                        </div>
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] leading-4 text-stone-500">
                      Only the owner can change prices. If the supplier price
                      changed, receive the stock and tell the owner.
                    </p>
                  </div>
                )}

                <div>
                  <FormField
                    label="Note"
                    value={
                      receiveForm.note
                    }
                    onChange={(value) =>
                      setReceiveForm({
                        ...receiveForm,
                        note: value,
                      })
                    }
                    placeholder="Optional note"
                  />

                  <SuggestionChips
                    suggestions={RECEIVE_NOTE_SUGGESTIONS}
                    value={receiveForm.note}
                    onSelect={(note) =>
                      setReceiveForm({
                        ...receiveForm,
                        note,
                      })
                    }
                  />
                </div>

                {receiveForm.quantity && (
                  <div className="rounded-xl bg-stone-50 p-4">
                    <div className="text-xs text-stone-400">
                      Stock after receiving
                    </div>

                    <div className="mt-1 text-2xl font-bold text-stone-900">
                      {selectedProduct.stock +
                        Number(
                          receiveForm.quantity
                        )}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-3 border-t border-stone-100 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:justify-end sm:p-5">
                <button
                  onClick={() => {
                    setShowReceive(
                      false
                    );
                    setSelectedProduct(
                      null
                    );
                  }}
                  className="min-h-11 flex-1 rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-semibold text-stone-600 sm:flex-none"
                >
                  Cancel
                </button>

                <button
                  onClick={receiveStock}
                  className="liquid-button min-h-11 flex-1 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 sm:flex-none"
                >
                  Receive Stock
                </button>
              </div>
            </div>
          </div>
        )}

      {showAdjust &&
        selectedProduct && (
          <div className="modal-overlay fixed inset-0 z-50 flex items-end justify-center bg-stone-950/40 p-0 sm:items-center sm:p-4">
            <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[24px] bg-white shadow-2xl sm:rounded-2xl">
              <div className="flex items-center justify-between border-b border-stone-100 p-5">
                <div>
                  <div className="text-lg font-bold text-stone-900">
                    Adjust Stock
                  </div>
                  <div className="mt-1 text-xs text-stone-400">
                    {selectedProduct.name} · Current stock: {selectedProduct.stock}
                  </div>
                </div>
                <button
                  onClick={() => {
                    setShowAdjust(false);
                    setSelectedProduct(null);
                  }}
                  className="rounded-lg px-3 py-2 text-stone-400 hover:bg-stone-50 hover:text-stone-700"
                ><Icon name="close" className="h-5 w-5" /></button>
              </div>

              <div className="space-y-4 p-5">
                <div>
                  <label className="mb-2 block text-xs font-semibold text-stone-600">
                    Adjustment type
                  </label>
                  <select
                    value={adjustForm.adjustmentType}
                    onChange={(event) =>
                      setAdjustForm({
                        ...adjustForm,
                        adjustmentType: event.target.value,
                        reason:
                          ADJUST_REASONS[
                            event.target.value === "INCREASE"
                              ? "INCREASE"
                              : "DECREASE"
                          ][0],
                        customReason: "",
                      })
                    }
                    className="h-11 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm outline-none focus:border-stone-400"
                  >
                    <option value="DECREASE">Decrease stock</option>
                    <option value="INCREASE">Increase stock</option>
                  </select>
                </div>

                <div>
                  <label className="mb-2 block text-xs font-semibold text-stone-600">
                    Quantity
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={adjustForm.quantity}
                    onChange={(event) =>
                      setAdjustForm({
                        ...adjustForm,
                        quantity: event.target.value,
                      })
                    }
                    placeholder="Enter quantity"
                    className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm outline-none focus:border-stone-400 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-xs font-semibold text-stone-600">
                    Reason
                  </label>
                  <select
                    value={adjustForm.reason}
                    onChange={(event) =>
                      setAdjustForm({
                        ...adjustForm,
                        reason: event.target.value,
                        customReason: "",
                      })
                    }
                    className="h-11 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm outline-none focus:border-stone-400"
                  >
                    {ADJUST_REASONS[
                      adjustForm.adjustmentType === "INCREASE"
                        ? "INCREASE"
                        : "DECREASE"
                    ].map((reasonOption) => (
                      <option key={reasonOption} value={reasonOption}>
                        {reasonOption}
                      </option>
                    ))}
                  </select>

                  {adjustForm.reason === ADJUST_OTHER && (
                    <input
                      type="text"
                      value={adjustForm.customReason}
                      onChange={(event) =>
                        setAdjustForm({
                          ...adjustForm,
                          customReason: event.target.value,
                        })
                      }
                      maxLength={120}
                      autoFocus
                      placeholder="Type the reason, e.g. Rats damaged 2 packs"
                      className="mt-2 h-11 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 text-base outline-none focus:border-stone-400 focus:bg-white sm:text-sm"
                    />
                  )}
                </div>

                <div>
                  <label className="mb-2 block text-xs font-semibold text-stone-600">
                    Note
                  </label>
                  <input
                    type="text"
                    value={adjustForm.note}
                    onChange={(event) =>
                      setAdjustForm({
                        ...adjustForm,
                        note: event.target.value,
                      })
                    }
                    placeholder="Optional note"
                    className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm outline-none focus:border-stone-400 focus:bg-white"
                  />

                  <SuggestionChips
                    suggestions={ADJUST_NOTE_SUGGESTIONS}
                    value={adjustForm.note}
                    onSelect={(note) =>
                      setAdjustForm({
                        ...adjustForm,
                        note,
                      })
                    }
                  />
                </div>

                {adjustForm.quantity && Number(adjustForm.quantity) > 0 && (
                  <div className="rounded-xl bg-stone-50 p-4">
                    <div className="text-xs text-stone-400">Stock after adjustment</div>
                    <div className="mt-1 text-2xl font-bold text-stone-900">
                      {adjustForm.adjustmentType === "INCREASE"
                        ? selectedProduct.stock + Number(adjustForm.quantity)
                        : Math.max(0, selectedProduct.stock - Number(adjustForm.quantity))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-3 border-t border-stone-100 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:justify-end sm:p-5">
                <button
                  onClick={() => {
                    setShowAdjust(false);
                    setSelectedProduct(null);
                  }}
                  className="min-h-11 flex-1 rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-semibold text-stone-600 sm:flex-none"
                >
                  Cancel
                </button>
                <button
                  onClick={adjustStock}
                  disabled={adjusting}
                  className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {adjusting ? "Saving..." : "Save Adjustment"}
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}

/* =========================================================
   EXPENSES
========================================================= */

function ExpensesPage({
  currentUserId,
  isOwner,
}: {
  currentUserId: number;
  isOwner: boolean;
}) {
  const [expenses, setExpenses] = useState<any[]>([]);
  const [showAllExpenses, setShowAllExpenses] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({
    category: "Transport",
    amount: "",
    description: "",
  });

  const loadExpenses = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch("/api/expenses", {
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to load expenses.");
      }

      setExpenses(data.expenses || []);
    } catch (error) {
      console.error(error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to load expenses."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExpenses();
  }, []);

  const recordExpense = async () => {
    setError("");
    setMessage("");

    const amount = Number(form.amount);

    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter a valid expense amount.");
      return;
    }

    if (!form.category.trim()) {
      setError("Select an expense category.");
      return;
    }

    try {
      setSaving(true);

      const response = await fetch("/api/expenses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: currentUserId,
          category: form.category,
          amount,
          description: form.description.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to record expense.");
      }

      setMessage("Expense recorded successfully.");
      setForm({
        category: "Transport",
        amount: "",
        description: "",
      });
      setShowForm(false);
      await loadExpenses();
    } catch (error) {
      console.error(error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to record expense."
      );
    } finally {
      setSaving(false);
    }
  };

  const totalRecorded = expenses.reduce((total, expense) => {
    return total + Number(expense.amount || 0);
  }, 0);

  const todayTotal = expenses.reduce((total, expense) => {
    return total + Number(expense.amount || 0);
  }, 0);

  const visibleExpenses = showAllExpenses
    ? expenses
    : expenses.slice(0, 5);

  const formatDate = (createdAt: string) => {
    try {
      return new Date(`${createdAt.replace(" ", "T")}Z`).toLocaleString([], {
        dateStyle: "medium",
        timeStyle: "short",
      });
    } catch {
      return createdAt;
    }
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      {/* HEADER */}
      <div className="mb-6 flex flex-col gap-4 sm:mb-7 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold tracking-tight text-stone-950">
            Expenses
          </h2>
          <p className="mt-1 max-w-xl text-sm leading-5 text-stone-500">
            Keep track of money spent by the shop and maintain a clear record of expenses.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
          <button
            type="button"
            onClick={loadExpenses}
            className="liquid-button min-h-11 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-stone-50 active:scale-[0.99]"
          >
            Refresh
          </button>
          {isOwner && <ClearLogsButton type="expenses" onCleared={loadExpenses} />}
          <button
            type="button"
            onClick={() => {
              setError("");
              setMessage("");
              setShowForm((current) => !current);
            }}
            className="liquid-button min-h-11 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 active:scale-[0.99]"
          >
            {showForm ? "Close Form" : "+ Record Expense"}
          </button>
        </div>
      </div>

      {/* FEEDBACK */}
      {message && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/90 p-4 shadow-sm">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-700">
            ✓
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-emerald-700">Expense recorded</div>
            <div className="mt-0.5 text-xs leading-5 text-emerald-600">{message}</div>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-red-200/80 bg-red-50/90 p-4 shadow-sm">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-100 text-sm font-bold text-red-700">
            !
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-red-700">Something needs attention</div>
            <div className="mt-0.5 text-xs leading-5 text-red-600">{error}</div>
          </div>
        </div>
      )}

      {/* RECORD EXPENSE FORM */}
      {showForm && (
        <section className="mb-5 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <div className="border-b border-stone-200 bg-white px-5 py-4 sm:px-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-900 text-sm font-bold text-white shadow-sm">
                ₵
              </div>
              <div>
                <h3 className="font-semibold text-stone-950">Record an expense</h3>
                <p className="mt-1 text-xs leading-5 text-stone-400">
                  Enter the amount spent and what the money was used for.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-stone-600">
                  Category
                </label>
                <select
                  value={form.category}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      category: event.target.value,
                    }))
                  }
                  className="h-12 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-800 outline-none transition focus:border-stone-400 focus:ring-2 focus:ring-stone-900/5"
                >
                  <option>Transport</option>
                  <option>Electricity</option>
                  <option>Water</option>
                  <option>Packaging</option>
                  <option>Rent</option>
                  <option>Supplies</option>
                  <option>Other</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-stone-600">
                  Amount (GH₵)
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-stone-400">
                    GH₵
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={form.amount}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        amount: event.target.value,
                      }))
                    }
                    placeholder="0.00"
                    className="h-12 w-full rounded-xl border border-stone-200 bg-white pl-14 pr-3 text-sm font-semibold text-stone-800 outline-none transition focus:border-stone-400 focus:ring-2 focus:ring-stone-900/5"
                  />
                </div>
              </div>

              <div className="sm:col-span-1">
                <label className="mb-1.5 block text-xs font-semibold text-stone-600">
                  Description
                </label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                  placeholder="e.g. Taxi to market"
                  className="h-12 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-800 outline-none transition focus:border-stone-400 focus:ring-2 focus:ring-stone-900/5"
                />

                <SuggestionChips
                  suggestions={
                    EXPENSE_DESCRIPTION_SUGGESTIONS[form.category] ?? []
                  }
                  value={form.description}
                  onSelect={(description) =>
                    setForm((current) => ({
                      ...current,
                      description,
                    }))
                  }
                />
              </div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-11 rounded-xl border border-stone-200 bg-white px-5 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-white active:scale-[0.99]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={recordExpense}
                disabled={saving}
                className="liquid-button min-h-11 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60 active:scale-[0.99]"
              >
                {saving ? "Saving..." : "Save Expense"}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* SUMMARY */}
      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard
          title="Today's Expenses"
          value={`GH₵${todayTotal.toFixed(2)}`}
          detail="Recorded expenses"
          icon="−"
        />
        <StatCard
          title="Total Recorded"
          value={`GH₵${totalRecorded.toFixed(2)}`}
          detail={`${expenses.length} recorded expense${expenses.length === 1 ? "" : "s"}`}
          icon="₵"
        />
      </div>

      {/* EXPENSE HISTORY */}
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
        <div className="flex flex-col gap-3 border-b border-stone-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h3 className="font-semibold text-stone-950">Recent expenses</h3>
            <p className="mt-1 text-xs leading-5 text-stone-400">
              Expenses recorded in the shop.
            </p>
          </div>
          {expenses.length > 0 && (
            <div className="self-start rounded-full bg-stone-100/80 px-2.5 py-1 text-[10px] font-semibold text-stone-500">
              {expenses.length} record{expenses.length === 1 ? "" : "s"}
            </div>
          )}
        </div>

        {loading ? (
          <div className="grid gap-3 p-5 sm:p-6">
            {[1, 2, 3].map((item) => (
              <div
                key={item}
                className="h-16 animate-pulse rounded-xl bg-stone-100/80"
              />
            ))}
          </div>
        ) : expenses.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-100 text-lg text-stone-500">
              ₵
            </div>
            <p className="mt-4 text-sm font-semibold text-stone-600">
              No expenses recorded yet
            </p>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-stone-400">
              Record your first business expense to start building the expense history.
            </p>
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="mt-4 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
            >
              + Record Expense
            </button>
          </div>
        ) : (
          <>
            {/* MOBILE CARDS */}
            <div className="space-y-3 p-4 sm:hidden">
              {visibleExpenses.map((expense) => (
                <div
                  key={expense.id}
                  className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-stone-800">
                        {expense.category}
                      </div>
                      <div className="mt-1 text-[11px] text-stone-400">
                        {formatDate(expense.created_at)}
                      </div>
                    </div>
                    <div className="shrink-0 rounded-full bg-stone-900 px-2.5 py-1 text-xs font-bold text-white">
                      GH₵{Number(expense.amount).toFixed(2)}
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl bg-stone-50/80 px-3 py-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                      Description
                    </div>
                    <div className="mt-1 text-xs leading-5 text-stone-600">
                      {expense.description || "No description provided"}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-stone-100 pt-3">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                      Recorded by
                    </span>
                    <span className="text-xs font-medium text-stone-600">
                      {expense.staff || "Unknown"}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* DESKTOP TABLE */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[650px] text-left">
                <thead>
                  <tr className="border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-400">
                    <th className="px-5 py-3 font-semibold">Date</th>
                    <th className="px-5 py-3 font-semibold">Category</th>
                    <th className="px-5 py-3 font-semibold">Description</th>
                    <th className="px-5 py-3 font-semibold">Recorded by</th>
                    <th className="px-5 py-3 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleExpenses.map((expense) => (
                    <tr
                      key={expense.id}
                      className="border-b border-stone-50 transition last:border-0 hover:bg-stone-50"
                    >
                      <td className="px-5 py-4 text-xs text-stone-500">
                        {formatDate(expense.created_at)}
                      </td>
                      <td className="px-5 py-4">
                        <span className="rounded-full bg-stone-100 px-2.5 py-1 text-[10px] font-semibold text-stone-600">
                          {expense.category}
                        </span>
                      </td>
                      <td className="max-w-[280px] px-5 py-4 text-xs text-stone-500">
                        <span className="block truncate">
                          {expense.description || "—"}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-xs text-stone-500">
                        {expense.staff || "Unknown"}
                      </td>
                      <td className="px-5 py-4 text-right text-sm font-bold text-stone-800">
                        GH₵{Number(expense.amount).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {expenses.length > 5 && (
              <div className="border-t border-stone-100 px-5 py-3 text-center">
                <button
                  type="button"
                  onClick={() =>
                    setShowAllExpenses((current) => !current)
                  }
                  className="min-h-9 rounded-lg px-3 text-xs font-semibold text-stone-600 transition hover:bg-stone-100 hover:text-stone-900"
                >
                  {showAllExpenses
                    ? "Show less ↑"
                    : `Show more ↓ (${expenses.length - 5} more)`}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/* =========================================================
   REPORTS
========================================================= */

function ReportsPage() {
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadReports = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch("/api/reports", {
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to load reports.");
      }

      setReport(data);
    } catch (error) {
      console.error(error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to load reports."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, []);

  const formatMoney = (amount: number) => formatCedis(amount);

  if (loading) {
    return (
      <div className="mx-auto max-w-[1400px]">
        <PageIntro
          title="Reports"
          description="Understand how the business is performing."
        />

        <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className="h-[118px] animate-pulse rounded-2xl border border-stone-200 bg-white"
            />
          ))}
        </div>

        <div className="mt-5 grid gap-5 xl:grid-cols-2">
          {[1, 2].map((item) => (
            <div
              key={item}
              className="h-[300px] animate-pulse rounded-2xl border border-stone-200 bg-white"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-[1400px]">
        <PageIntro
          title="Reports"
          description="Understand how the business is performing."
        />

        <div className="mt-7 rounded-2xl border border-red-200 bg-red-50/90 p-5 shadow-sm sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-100 text-sm font-bold text-red-600">
              !
            </div>

            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-red-700">Reports error</h3>
              <p className="mt-1 text-sm leading-5 text-red-600">{error}</p>

              <button
                type="button"
                onClick={loadReports}
                className="mt-4 min-h-10 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-red-700 active:scale-[0.99]"
              >
                Try again
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const totals = report?.totals ?? {};
  const topProducts = report?.topProducts ?? [];
  const paymentBreakdown = report?.paymentBreakdown ?? [];

  const transactions = Number(totals.transactions || 0);
  const sales = Number(totals.sales || 0);
  const grossProfit = Number(totals.grossProfit || 0);
  const expenses = Number(totals.expenses || 0);
  const estimatedNet = Number(totals.estimatedNet || 0);

  const maxUnits = Math.max(
    ...topProducts.map((item: any) => Number(item.units || 0)),
    1
  );

  const maxPayment = Math.max(
    ...paymentBreakdown.map((item: any) => Number(item.total || 0)),
    1
  );

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-6 flex flex-col gap-4 sm:mb-7 sm:flex-row sm:items-end sm:justify-between">
        <PageIntro
          title="Reports"
          description="Understand how the business is performing."
        />

        <button
          type="button"
          onClick={loadReports}
          className="liquid-button inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-xs font-semibold text-stone-600 transition hover:bg-stone-50 active:scale-[0.99] sm:self-auto"
        >
          
          Refresh report
        </button>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <span className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-[10px] font-semibold text-stone-600">
          {report?.period || "Current week"}
        </span>

        <span className="text-xs text-stone-400">
          Based on recorded shop activity
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Sales This Week"
          value={formatMoney(sales)}
          detail={`${transactions} ${transactions === 1 ? "transaction" : "transactions"}`}
          icon="₵"
        />

        <StatCard
          title="Gross Profit"
          value={formatMoney(grossProfit)}
          detail="Sales minus recorded product costs"
          icon="↗"
        />

        <StatCard
          title="Expenses"
          value={formatMoney(expenses)}
          detail="Recorded this week"
          icon="−"
        />

        <StatCard
          title="Estimated Net"
          value={formatMoney(estimatedNet)}
          detail="Gross profit minus expenses"
          icon="="
        />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04)] sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold text-stone-950">Top-selling products</h3>
              <p className="mt-1 text-xs leading-5 text-stone-400">
                Products with the highest recorded unit sales this week.
              </p>
            </div>

            {topProducts.length > 0 && (
              <span className="shrink-0 rounded-full bg-stone-100 px-2.5 py-1 text-[10px] font-semibold text-stone-500">
                {topProducts.length} products
              </span>
            )}
          </div>

          {topProducts.length === 0 ? (
            <div className="rounded-xl bg-stone-50/80 px-4 py-10 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-stone-100 text-stone-400"><Icon name="reports" className="h-5 w-5" /></div>
              <p className="mt-3 text-sm font-semibold text-stone-600">
                No product sales yet
              </p>
              <p className="mt-1 text-xs leading-5 text-stone-400">
                Completed sales will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {topProducts.map(
                (item: { name: string; units: number }, index: number) => {
                  const units = Number(item.units || 0);
                  const width = `${Math.max((units / maxUnits) * 100, 5)}%`;

                  return (
                    <div
                      key={item.name}
                      className="rounded-xl px-2 py-3 transition hover:bg-stone-50 sm:px-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-[10px] font-bold text-stone-500">
                            {index + 1}
                          </span>
                          <span className="truncate text-sm font-medium text-stone-700">
                            {item.name}
                          </span>
                        </div>

                        <span className="shrink-0 text-sm font-semibold text-stone-900">
                          {units} {units === 1 ? "unit" : "units"}
                        </span>
                      </div>

                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-100">
                        <div
                          className="h-full rounded-full bg-stone-800 transition-all duration-500"
                          style={{ width }}
                        />
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04)] sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold text-stone-950">Payment breakdown</h3>
              <p className="mt-1 text-xs leading-5 text-stone-400">
                Recorded sales grouped by payment method this week.
              </p>
            </div>

            {paymentBreakdown.length > 0 && (
              <span className="shrink-0 rounded-full bg-stone-100 px-2.5 py-1 text-[10px] font-semibold text-stone-500">
                {paymentBreakdown.length} methods
              </span>
            )}
          </div>

          {paymentBreakdown.length === 0 ? (
            <div className="rounded-xl bg-stone-50/80 px-4 py-10 text-center">
              <div className="text-2xl text-stone-300">₵</div>
              <p className="mt-3 text-sm font-semibold text-stone-600">
                No payments recorded yet
              </p>
              <p className="mt-1 text-xs leading-5 text-stone-400">
                Payment activity will appear here after sales are completed.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {paymentBreakdown.map(
                (item: {
                  name: string;
                  total: number;
                  transactions: number;
                }) => {
                  const total = Number(item.total || 0);
                  const width = `${Math.max((total / maxPayment) * 100, 5)}%`;

                  return (
                    <div
                      key={item.name}
                      className="rounded-xl border border-stone-200 bg-white p-3.5 transition hover:bg-stone-50"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-stone-700">
                            {item.name}
                          </div>
                          <div className="mt-1 text-[11px] text-stone-400">
                            {item.transactions} {item.transactions === 1 ? "transaction" : "transactions"}
                          </div>
                        </div>

                        <span className="shrink-0 text-sm font-bold text-stone-900">
                          {formatMoney(total)}
                        </span>
                      </div>

                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stone-100">
                        <div
                          className="h-full rounded-full bg-stone-500 transition-all duration-500"
                          style={{ width }}
                        />
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          )}
        </section>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Transactions
          </div>
          <div className="mt-2 text-2xl font-bold text-stone-950">
            {transactions}
          </div>
          <p className="mt-1 text-xs leading-5 text-stone-400">
            Completed sales during this reporting period
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Average sale
          </div>
          <div className="mt-2 text-2xl font-bold text-stone-950">
            {formatMoney(transactions > 0 ? sales / transactions : 0)}
          </div>
          <p className="mt-1 text-xs leading-5 text-stone-400">
            Average recorded sale value
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Net position
          </div>
          <div className="mt-2 text-2xl font-bold text-stone-950">
            {formatMoney(estimatedNet)}
          </div>
          <p className="mt-1 text-xs leading-5 text-stone-400">
            Gross profit after recorded expenses
          </p>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   STAFF
========================================================= */


function StaffPage() {
  const [activities, setActivities] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [creatingEmployee, setCreatingEmployee] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<number | null>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [showAllActivities, setShowAllActivities] = useState(false);
  const [resetTarget, setResetTarget] = useState<{ id: number; name: string } | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [resetError, setResetError] = useState("");
  const [resettingPassword, setResettingPassword] = useState(false);

  useEscapeKey(Boolean(resetTarget) || showAddEmployee, () => {
    setResetTarget(null);
    setShowAddEmployee(false);
  });
  const [employeeForm, setEmployeeForm] = useState({
    name: "",
    username: "",
    password: "",
    role: "staff",
  });

  const loadStaff = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch("/api/staff", {
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Failed to load staff information."
        );
      }

      setActivities(data.activities || []);
      setUsers(data.users || []);
    } catch (error) {
      console.error(error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to load staff information."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStaff();
  }, []);

  const createEmployee = async () => {
    setError("");
    setSuccessMessage("");

    const name = employeeForm.name.trim();
    const username = employeeForm.username.trim().toLowerCase();
    const password = employeeForm.password;

    if (!name || !username || !password) {
      setError("Enter the employee name, username and password.");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    try {
      setCreatingEmployee(true);

      const response = await fetch("/api/staff", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name,
          username,
          password,
          role: employeeForm.role,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Failed to create employee account."
        );
      }

      setSuccessMessage(`${name}'s account was created successfully.`);

      setEmployeeForm({
        name: "",
        username: "",
        password: "",
        role: "staff",
      });

      setShowAddEmployee(false);
      await loadStaff();
    } catch (error) {
      console.error(error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to create employee account."
      );
    } finally {
      setCreatingEmployee(false);
    }
  };

  const updateAccountStatus = async (
    userId: number,
    action: "activate" | "deactivate"
  ) => {
    const employee = users.find((user) => user.id === userId);

    if (!employee) return;

    const actionLabel =
      action === "deactivate" ? "deactivate" : "reactivate";

    const confirmed = window.confirm(
      `Are you sure you want to ${actionLabel} ${employee.name}'s account?`
    );

    if (!confirmed) return;

    try {
      setUpdatingUserId(userId);
      setError("");
      setSuccessMessage("");

      const response = await fetch("/api/staff", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId,
          action,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Failed to update employee account."
        );
      }

      setSuccessMessage(data.message || "Account updated successfully.");
      await loadStaff();
    } catch (error) {
      console.error(error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to update employee account."
      );
    } finally {
      setUpdatingUserId(null);
    }
  };

  const openResetPassword = (user: { id: number; name: string }) => {
    setResetTarget({ id: user.id, name: user.name });
    setResetPassword("");
    setResetConfirm("");
    setResetError("");
  };

  const submitResetPassword = async () => {
    if (!resetTarget) return;

    if (resetPassword.length < 6) {
      setResetError("Use at least 6 characters.");
      return;
    }

    if (resetPassword !== resetConfirm) {
      setResetError("The two passwords do not match.");
      return;
    }

    try {
      setResettingPassword(true);
      setResetError("");

      const response = await fetch("/api/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: resetTarget.id,
          action: "reset-password",
          newPassword: resetPassword,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Could not reset the password.");
      }

      setSuccessMessage(data.message || "Password reset.");
      setResetTarget(null);
    } catch (error) {
      setResetError(
        error instanceof Error ? error.message : "Could not reset the password."
      );
    } finally {
      setResettingPassword(false);
    }
  };

  const formatTime = (dateString: string) => {
    const date = new Date(`${dateString.replace(" ", "T")}Z`);

    return date.toLocaleString([], {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  const getActivityLabel = (type: string) => {
    switch (type) {
      case "SALE":
        return "Sale";
      case "RECEIVED":
        return "Stock";
      case "INITIAL_STOCK":
        return "Inventory";
      default:
        return "Activity";
    }
  };

  const visibleActivities = showAllActivities
    ? activities
    : activities.slice(0, 5);

  const activeUsers = users.filter((user) => Number(user.active) === 1).length;
  const inactiveUsers = users.length - activeUsers;

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>

          <h2 className="text-2xl font-bold tracking-tight text-stone-950">
            Staff Management
          </h2>

          <p className="mt-1 max-w-2xl text-sm leading-6 text-stone-500">
            Manage employee access and review recent activity across the shop.
          </p>
        </div>

        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <button
            onClick={() => {
              setError("");
              setSuccessMessage("");
              setShowAddEmployee((current) => !current);
            }}
            className="liquid-button min-h-11 flex-1 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 active:scale-[0.99] sm:flex-none"
          >
            {showAddEmployee ? "Close Form" : "+ Add Employee"}
          </button>

          <button
            onClick={loadStaff}
            disabled={loading}
            className="min-h-11 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-600 shadow-sm transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
          <ClearLogsButton type="all" onCleared={loadStaff} />
        </div>
      </div>

      {successMessage && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/85 p-4 shadow-sm">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700">
            ✓
          </div>
          <div>
            <p className="text-sm font-semibold text-emerald-800">Updated successfully</p>
            <p className="mt-0.5 text-xs leading-5 text-emerald-700/80">{successMessage}</p>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-red-200/80 bg-red-50/85 p-4 shadow-sm">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-100 text-xs font-bold text-red-700">
            !
          </div>
          <div>
            <p className="text-sm font-semibold text-red-800">Something went wrong</p>
            <p className="mt-0.5 text-xs leading-5 text-red-700/80">{error}</p>
          </div>
        </div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Accounts</p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-stone-950">{users.length}</p>
          <p className="mt-1 text-[11px] text-stone-400">All registered users</p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Active</p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-emerald-700">{activeUsers}</p>
          <p className="mt-1 text-[11px] text-stone-400">Can sign in</p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Inactive</p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-stone-700">{inactiveUsers}</p>
          <p className="mt-1 text-[11px] text-stone-400">Access disabled</p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Activities</p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-stone-950">{activities.length}</p>
          <p className="mt-1 text-[11px] text-stone-400">Recorded actions</p>
        </div>
      </div>

      {showAddEmployee && (
        <section className="mb-5 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <div className="border-b border-stone-100/80 bg-white px-5 py-4 sm:px-6">
            <h3 className="font-semibold text-stone-950">Add Employee</h3>
            <p className="mt-1 text-xs leading-5 text-stone-400">
              Create a login account for a new employee.
            </p>
          </div>

          <div className="p-5 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Employee name"
                value={employeeForm.name}
                onChange={(value) =>
                  setEmployeeForm((current) => ({ ...current, name: value }))
                }
                placeholder="e.g. Ama Mensah"
              />

              <FormField
                label="Username"
                value={employeeForm.username}
                onChange={(value) =>
                  setEmployeeForm((current) => ({
                    ...current,
                    username: value,
                  }))
                }
                placeholder="e.g. ama"
              />

              <FormField
                label="Password"
                type="password"
                value={employeeForm.password}
                onChange={(value) =>
                  setEmployeeForm((current) => ({
                    ...current,
                    password: value,
                  }))
                }
                placeholder="At least 6 characters"
              />

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-stone-600">
                  Role
                </label>

                <select
                  value={employeeForm.role}
                  onChange={(event) =>
                    setEmployeeForm((current) => ({
                      ...current,
                      role: event.target.value,
                    }))
                  }
                  className="h-11 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm outline-none transition focus:border-stone-400 focus:ring-2 focus:ring-stone-200/70"
                >
                  <option value="staff">Staff</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowAddEmployee(false);
                  setError("");
                }}
                className="min-h-11 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-stone-50"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={createEmployee}
                disabled={creatingEmployee}
                className="min-h-11 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {creatingEmployee ? "Creating..." : "Create Employee"}
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="mb-5 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
        <div className="flex flex-col gap-3 border-b border-stone-100/80 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h3 className="font-semibold text-stone-950">Employee Accounts</h3>
            <p className="mt-1 text-xs leading-5 text-stone-400">
              Manage who can access the shop system.
            </p>
          </div>

          <span className="w-fit rounded-full bg-stone-100/90 px-2.5 py-1 text-[10px] font-semibold text-stone-500">
            {users.length} {users.length === 1 ? "account" : "accounts"}
          </span>
        </div>

        <div className="p-4 sm:p-5">
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((item) => (
                <div key={item} className="animate-pulse rounded-xl bg-stone-50 p-4">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-full bg-stone-200" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-32 rounded bg-stone-200" />
                      <div className="h-2.5 w-20 rounded bg-stone-100" />
                    </div>
                    <div className="h-9 w-24 rounded-lg bg-stone-200" />
                  </div>
                </div>
              ))}
            </div>
          ) : users.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 p-8 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-stone-100 text-stone-500">
                +
              </div>
              <p className="mt-3 text-sm font-semibold text-stone-600">No employee accounts found</p>
              <p className="mt-1 text-xs text-stone-400">Use Add Employee to create an account.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {users.map((user) => {
                const isActive = Number(user.active) === 1;
                const isOwner = user.role?.toLowerCase() === "owner";
                const updating = updatingUserId === user.id;

                return (
                  <div
                    key={user.id}
                    className="flex flex-col gap-4 rounded-2xl border border-stone-100/90 bg-stone-50/75 p-4 transition hover:border-stone-200 hover:bg-stone-50 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-stone-900 text-sm font-bold text-white shadow-sm">
                        {user.name?.charAt(0)?.toUpperCase() || "?"}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-stone-800">
                            {user.name}
                          </span>

                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                              isOwner
                                ? "bg-violet-50 text-violet-600"
                                : "bg-stone-200 text-stone-600"
                            }`}
                          >
                            {user.role}
                          </span>

                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                              isActive
                                ? "bg-emerald-50 text-emerald-600"
                                : "bg-red-50 text-red-600"
                            }`}
                          >
                            {isActive ? "Active" : "Inactive"}
                          </span>
                        </div>

                        <div className="mt-1 text-xs text-stone-400">@{user.username}</div>
                      </div>
                    </div>

                    <div className="flex w-full shrink-0 items-center gap-2 lg:w-auto lg:justify-end">
                      {isOwner ? (
                        <span className="text-[11px] font-medium text-stone-400">Owner account protected</span>
                      ) : (
                        <>
                        <button
                          type="button"
                          disabled={updating}
                          onClick={() => openResetPassword(user)}
                          className="min-h-10 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60 lg:w-auto"
                        >
                          Reset password
                        </button>
                        <button
                          type="button"
                          disabled={updating}
                          onClick={() =>
                            updateAccountStatus(
                              user.id,
                              isActive ? "deactivate" : "activate"
                            )
                          }
                          className={`min-h-10 w-full rounded-xl px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 lg:w-auto ${
                            isActive
                              ? "border border-red-200 bg-white text-red-600 hover:bg-red-50"
                              : "bg-emerald-700 text-white hover:bg-emerald-800"
                          }`}
                        >
                          {updating
                            ? "Updating..."
                            : isActive
                              ? "Deactivate"
                              : "Reactivate"}
                        </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {resetTarget && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-end justify-center bg-stone-950/40 p-0 sm:items-center sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-password-title"
            className="w-full max-w-md rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl"
          >
            <div className="flex items-start justify-between border-b border-stone-100 px-5 py-4">
              <div>
                <h3 id="reset-password-title" className="text-[15px] font-semibold text-stone-900">
                  Reset password
                </h3>
                <p className="mt-0.5 text-xs text-stone-500">
                  Set a new password for {resetTarget.name}. They will be signed out and must use the new one.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setResetTarget(null)}
                className="-mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 px-5 py-4">
              {resetError && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] font-medium text-red-800">
                  {resetError}
                </div>
              )}

              <div>
                <label htmlFor="reset-new-password" className="mb-1.5 block text-[13px] font-medium text-stone-700">
                  New password
                </label>
                <input
                  id="reset-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={resetPassword}
                  onChange={(event) => setResetPassword(event.target.value)}
                  className="h-11 w-full rounded-xl border border-stone-200 px-3 text-sm outline-none"
                />
              </div>

              <div>
                <label htmlFor="reset-confirm-password" className="mb-1.5 block text-[13px] font-medium text-stone-700">
                  Type it again
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={resetConfirm}
                  onChange={(event) => setResetConfirm(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !resettingPassword) void submitResetPassword();
                  }}
                  className="h-11 w-full rounded-xl border border-stone-200 px-3 text-sm outline-none"
                />
              </div>
            </div>

            <div className="flex gap-2 border-t border-stone-100 px-5 py-4">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="h-11 flex-1 rounded-xl border border-stone-200 text-sm font-semibold text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resettingPassword}
                onClick={submitResetPassword}
                className="h-11 flex-1 rounded-xl bg-emerald-700 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {resettingPassword ? "Saving..." : "Set new password"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mb-4 flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-sm text-stone-600"><Icon name="staff" className="h-[18px] w-[18px]" /></div>
        <div>
          <div className="text-sm font-semibold text-stone-700">Activity monitoring</div>
          <p className="mt-1 text-xs leading-5 text-stone-400">
            Sales and stock-related activities are recorded so the owner can review what happened in the shop.
          </p>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
        <div className="flex flex-col gap-1 border-b border-stone-100/80 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h3 className="font-semibold text-stone-950">Recent Activity</h3>
            <p className="mt-1 text-xs text-stone-400">The latest recorded sales and stock actions.</p>
          </div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">{activities.length} recorded</span>
        </div>

        {loading ? (
          <div className="space-y-3 p-5 sm:p-6">
            {[1, 2, 3, 4, 5].map((item) => (
              <div key={item} className="animate-pulse flex items-center gap-3 rounded-xl bg-stone-50 p-4">
                <div className="h-10 w-10 rounded-full bg-stone-200" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-3/5 rounded bg-stone-200" />
                  <div className="h-2.5 w-2/5 rounded bg-stone-100" />
                </div>
                <div className="hidden h-2.5 w-24 rounded bg-stone-100 sm:block" />
              </div>
            ))}
          </div>
        ) : activities.length === 0 ? (
          <div className="p-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-lg text-stone-500">✓</div>
            <p className="mt-4 text-sm font-semibold text-stone-600">No activity yet</p>
            <p className="mt-1 text-xs text-stone-400">Sales and inventory actions will appear here.</p>
          </div>
        ) : (
          <div>
            {visibleActivities.map((activity, index) => (
              <div
                key={`${activity.type}-${activity.id}-${index}`}
                className="flex items-start gap-3 border-b border-stone-100/80 px-4 py-4 transition hover:bg-stone-50/60 sm:items-center sm:gap-4 sm:px-6"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-stone-100 text-sm font-bold text-stone-700">
                  {activity.person?.charAt(0)?.toUpperCase() || "?"}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm leading-5 text-stone-700">
                      <strong>{activity.person}</strong> {activity.action}
                    </p>

                    <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-stone-500">
                      {getActivityLabel(activity.type)}
                    </span>
                  </div>

                  <p className="mt-1 text-xs leading-5 text-stone-400">{activity.detail}</p>

                  <p className="mt-1 text-[10px] text-stone-400 sm:hidden">
                    {formatTime(activity.created_at)}
                  </p>
                </div>

                <div className="hidden shrink-0 text-right text-[11px] text-stone-400 sm:block">
                  {formatTime(activity.created_at)}
                </div>
              </div>
            ))}

            {activities.length > 5 && (
              <div className="border-t border-stone-100 bg-stone-50/70 px-4 py-4 sm:px-6">
                <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
                  <p className="text-xs text-stone-400">
                    {showAllActivities
                      ? `Showing all ${activities.length} activities`
                      : `Showing the 5 most recent of ${activities.length} activities`}
                  </p>

                  <button
                    type="button"
                    onClick={() => setShowAllActivities((current) => !current)}
                    className="min-h-10 rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-600 transition hover:bg-stone-100"
                  >
                    {showAllActivities
                      ? "Show less ↑"
                      : `Show more ↓ (${activities.length - 5} older)`}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
/* =========================================================
   REUSABLE COMPONENTS
========================================================= */

function StatCard({
  title,
  value,
  detail,
  icon,
  warning = false,
}: {
  title: string;
  value: string;
  detail: string;
  icon: string;
  warning?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)] p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-[12px] font-medium text-stone-500">
            {title}
          </p>

          <p className="mt-1.5 text-[26px] font-semibold leading-tight tracking-tight text-stone-900">
            {value}
          </p>
        </div>

        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${
            warning
              ? "bg-amber-50 text-amber-700"
              : "bg-stone-100 text-stone-600"
          }`}
        >
          {(() => {
            const drawn: Record<string, IconName> = {
              "!": "alert",
              "↗": "trending",
              "−": "expenses",
              "▤": "inventory",
              "=": "equals",
            };
            return drawn[icon] ? (
              <Icon name={drawn[icon]} className="h-[18px] w-[18px]" />
            ) : (
              icon
            );
          })()}
        </div>
      </div>

      {detail && (
        <p className="mt-3 text-xs text-stone-400">
          {detail}
        </p>
      )}
    </div>
  );
}

function SalesBar({
  time,
  amount,
  width,
}: {
  time: string;
  amount: string;
  width: string;
}) {
  return (
    <div className="grid grid-cols-[45px_1fr_65px] items-center gap-3">
      <span className="text-[11px] text-stone-400">
        {time}
      </span>

      <div className="h-2 overflow-hidden rounded-full bg-stone-100">
        <div
          className="h-full rounded-full bg-emerald-600"
          style={{ width }}
        />
      </div>

      <span className="text-right text-[11px] font-semibold text-stone-600">
        {amount}
      </span>
    </div>
  );
}

function PageIntro({
  title,
  description,
  button,
}: {
  title: string;
  description: string;
  button?: string;
}) {
  return (
    <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-stone-950">
          {title}
        </h2>

        <p className="mt-1 text-sm text-stone-500">
          {description}
        </p>
      </div>

      {button && (
        <button className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800">
          {button}
        </button>
      )}
    </div>
  );
}

function DataTable({
  headers,
  rows,
  statusColumn = false,
}: {
  headers: string[];
  rows: string[][];
  statusColumn?: boolean;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[650px] text-left">
          <thead>
            <tr className="border-b border-stone-100">
              {headers.map((header) => (
                <th
                  key={header}
                  className="px-5 py-4 text-[10px] font-bold uppercase tracking-wider text-stone-400"
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {rows.map((row, rowIndex) => (
              <tr
                key={rowIndex}
                className="border-b border-stone-50 last:border-0 hover:bg-stone-50/70"
              >
                {row.map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className="px-5 py-4 text-sm text-stone-600"
                  >
                    {statusColumn &&
                    cellIndex === row.length - 1 ? (
                      <span
                        className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                          cell === "Low"
                            ? "bg-red-50 text-red-600"
                            : "bg-emerald-50 text-emerald-600"
                        }`}
                      >
                        {cell}
                      </span>
                    ) : (
                      cell
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function FormField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
}) {
  const inputId = useId();

  return (
    <div>
      <label htmlFor={inputId} className="mb-1.5 block text-xs font-semibold text-stone-600">
        {label}
      </label>

      <input
        id={inputId}
        type={type}
        value={value}
        onChange={(event) =>
          onChange(event.target.value)
        }
        placeholder={placeholder}
        min={
          type === "number"
            ? "0"
            : undefined
        }
        step={
          type === "number"
            ? "0.01"
            : undefined
        }
        className="h-11 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm outline-none transition focus:border-stone-400"
      />
    </div>
  );
}

/* =========================================================
   SETTINGS
========================================================= */

function SettingsPage() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [shopName, setShopName] = useState("My Shop");
  const [receiptFooter, setReceiptFooter] = useState(
    "Thank you for shopping with us. Please come again."
  );
  const [lowStockThreshold, setLowStockThreshold] = useState("5");
  const [receiptShowStaff, setReceiptShowStaff] = useState(true);
  const [receiptShowPayment, setReceiptShowPayment] = useState(true);
  const [receiptShowDatetime, setReceiptShowDatetime] = useState(true);
  const [ownerProfileImage, setOwnerProfileImage] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const profileInputRef = useRef<HTMLInputElement | null>(null);

  const [passwordSaving, setPasswordSaving] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsSaving, setSettingsSaving] = useState(false);

  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [settingsSuccess, setSettingsSuccess] = useState("");

  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [passkeySuccess, setPasskeySuccess] = useState("");
  const [passkeyError, setPasskeyError] = useState("");

  useEffect(() => {
    let cancelled = false;

    const loadSettings = async () => {
      try {
        setSettingsLoading(true);
        setSettingsError("");

        const response = await fetch("/api/settings", {
          cache: "no-store",
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Unable to load shop settings.");
        }

        if (cancelled) return;

        const settings = data.settings;

        setShopName(settings.shopName ?? "My Shop");
        setReceiptFooter(
          settings.receiptFooter ??
            "Thank you for shopping with us. Please come again."
        );
        setLowStockThreshold(String(settings.lowStockThreshold ?? 5));
        setReceiptShowStaff(Boolean(settings.receiptShowStaff));
        setReceiptShowPayment(Boolean(settings.receiptShowPayment));
        setReceiptShowDatetime(Boolean(settings.receiptShowDatetime));
        setOwnerProfileImage(settings.ownerProfileImage || "");
      } catch (error) {
        if (cancelled) return;

        console.error(error);
        setSettingsError(
          error instanceof Error
            ? error.message
            : "Unable to load shop settings."
        );
      } finally {
        if (!cancelled) setSettingsLoading(false);
      }
    };

    loadSettings();

    return () => {
      cancelled = true;
    };
  }, []);

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordError("");
    setPasswordSuccess("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError("Complete all password fields.");
      return;
    }

    if (newPassword.length < 6) {
      setPasswordError("New password must be at least 6 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError("The new passwords do not match.");
      return;
    }

    if (currentPassword === newPassword) {
      setPasswordError(
        "New password must be different from your current password."
      );
      return;
    }

    try {
      setPasswordSaving(true);

      const response = await fetch("/api/settings/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to change password.");
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess(
        data.message ||
          "Password changed successfully. Please sign in again if requested."
      );
    } catch (error) {
      console.error(error);
      setPasswordError(
        error instanceof Error
          ? error.message
          : "Unable to change password."
      );
    } finally {
      setPasswordSaving(false);
    }
  };

  const enableFaceID = async () => {
    setPasskeyError("");
    setPasskeySuccess("");

    if (!browserSupportsWebAuthn()) {
      setPasskeyError("This browser does not support passkeys.");
      return;
    }

    try {
      setPasskeyLoading(true);

      const optionsResponse = await fetch(
        "/api/auth/passkey/register/options",
        {
          method: "POST",
          cache: "no-store",
        }
      );

      const optionsData = await optionsResponse.json();

      if (!optionsResponse.ok || !optionsData.options) {
        throw new Error(
          optionsData.error || "Unable to start Face ID setup."
        );
      }

      const registrationResponse = await startRegistration({
        optionsJSON: optionsData.options,
      });

      const verifyResponse = await fetch(
        "/api/auth/passkey/register/verify",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(registrationResponse),
        }
      );

      const verifyData = await verifyResponse.json();

      if (!verifyResponse.ok || !verifyData.success) {
        throw new Error(
          verifyData.error || "Unable to complete Face ID setup."
        );
      }

      setPasskeySuccess(
        verifyData.message ||
          "Face ID has been enabled for this account."
      );
    } catch (error) {
      console.error("Face ID setup failed:", error);
      setPasskeyError(
        error instanceof Error
          ? error.message
          : "Face ID setup was cancelled or failed."
      );
    } finally {
      setPasskeyLoading(false);
    }
  };

  const saveProfileImage = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      setSettingsError("Please select an image file.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setSettingsError("Profile pictures must be 2 MB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        setProfileSaving(true);
        setSettingsError("");
        const image = String(reader.result || "");
        const response = await fetch("/api/settings", {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ shopName, receiptFooter, lowStockThreshold: Number(lowStockThreshold), receiptShowStaff, receiptShowPayment, receiptShowDatetime, ownerProfileImage: image }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to save profile picture.");
        setOwnerProfileImage(image);
        window.dispatchEvent(new CustomEvent("my-shop-profile-updated", { detail: image }));
        setSettingsSuccess("Profile picture updated successfully.");
      } catch (error) {
        setSettingsError(error instanceof Error ? error.message : "Unable to save profile picture.");
      } finally { setProfileSaving(false); }
    };
    reader.readAsDataURL(file);
  };

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    setSettingsError("");
    setSettingsSuccess("");

    const threshold = Number(lowStockThreshold);

    if (!shopName.trim()) {
      setSettingsError("Shop name is required.");
      return;
    }

    if (!Number.isInteger(threshold) || threshold < 0 || threshold > 100000) {
      setSettingsError(
        "Low-stock threshold must be a whole number between 0 and 100000."
      );
      return;
    }

    try {
      setSettingsSaving(true);

      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          shopName: shopName.trim(),
          receiptFooter: receiptFooter.trim(),
          lowStockThreshold: threshold,
          receiptShowStaff,
          receiptShowPayment,
          receiptShowDatetime,
          ownerProfileImage,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to save shop settings.");
      }

      const settings = data.settings;

      setShopName(settings.shopName ?? shopName.trim());
      setReceiptFooter(settings.receiptFooter ?? receiptFooter.trim());
      setLowStockThreshold(String(settings.lowStockThreshold ?? threshold));
      setReceiptShowStaff(Boolean(settings.receiptShowStaff));
      setReceiptShowPayment(Boolean(settings.receiptShowPayment));
      setReceiptShowDatetime(Boolean(settings.receiptShowDatetime));
      window.dispatchEvent(
        new CustomEvent("my-shop-name-updated", {
          detail: settings.shopName ?? shopName.trim(),
        })
      );
      setSettingsSuccess(data.message || "Shop settings saved successfully.");
    } catch (error) {
      console.error(error);
      setSettingsError(
        error instanceof Error
          ? error.message
          : "Unable to save shop settings."
      );
    } finally {
      setSettingsSaving(false);
    }
  };

  const formDisabled = settingsLoading || settingsSaving;

  return (
    <div className="mx-auto max-w-[1080px]">
      <div className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-stone-950 sm:text-3xl">
            Settings
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-stone-500">
            Manage shop preferences, receipt behaviour, phone security, and the
            owner account.
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-sm">
          <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Configuration
          </div>
          <div className="mt-1 text-sm font-semibold text-stone-800">
            Saved to this shop
          </div>
        </div>
      </div>

      <section className="mb-5 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
        <div className="border-b border-stone-200 bg-white px-5 py-5 sm:px-6">
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">Profile</div>
          <h3 className="mt-1 text-lg font-semibold text-stone-950">Owner profile picture</h3>
          <p className="mt-1 text-xs leading-5 text-stone-500">This picture appears beside the owner account and administrator label before sign out.</p>
        </div>
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-stone-900 text-xl font-bold text-white shadow-lg">
              {ownerProfileImage ? <img src={ownerProfileImage} alt="Owner profile" className="h-full w-full object-cover" /> : "O"}
            </div>
            <div><div className="text-sm font-semibold text-stone-900">Owner account</div><div className="mt-1 text-xs text-stone-400">Upload a shop-owner photo, up to 2 MB.</div></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <input ref={profileInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void saveProfileImage(file); event.currentTarget.value = ""; }} />
            <button type="button" onClick={() => profileInputRef.current?.click()} disabled={profileSaving} className="min-h-11 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-60">{profileSaving ? "Saving..." : ownerProfileImage ? "Change Picture" : "Upload Picture"}</button>
            {ownerProfileImage && <button type="button" onClick={async () => { setProfileSaving(true); try { const response = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shopName, receiptFooter, lowStockThreshold: Number(lowStockThreshold), receiptShowStaff, receiptShowPayment, receiptShowDatetime, ownerProfileImage: "" }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to remove profile picture."); setOwnerProfileImage(""); window.dispatchEvent(new CustomEvent("my-shop-profile-updated", { detail: "" })); setSettingsSuccess("Profile picture removed."); } catch (error) { setSettingsError(error instanceof Error ? error.message : "Unable to remove profile picture."); } finally { setProfileSaving(false); } }} className="min-h-11 rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm font-semibold text-stone-600">Remove</button>}
          </div>
        </div>
      </section>

      <div className="space-y-5">
        <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <div className="border-b border-stone-200 bg-white px-5 py-5 sm:px-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-600">
                <Icon name="receipt" className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
                  Shop configuration
                </div>
                <h3 className="mt-1 text-lg font-semibold text-stone-950">
                  Shop details and receipt preferences
                </h3>
                <p className="mt-1 text-xs leading-5 text-stone-500">
                  Control the information shown across the shop and on printed
                  receipts.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6">
            {settingsError && (
              <div className="mb-5 rounded-2xl border border-red-200 bg-red-50/85 p-3.5">
                <p className="text-xs font-semibold text-red-700">
                  {settingsError}
                </p>
              </div>
            )}

            {settingsSuccess && (
              <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50/85 p-3.5">
                <p className="text-xs font-semibold text-emerald-700">
                  {settingsSuccess}
                </p>
              </div>
            )}

            {settingsLoading ? (
              <div className="space-y-5 animate-pulse">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="h-16 rounded-2xl bg-stone-100/80" />
                  <div className="h-16 rounded-2xl bg-stone-100/80" />
                </div>
                <div className="h-24 rounded-2xl bg-stone-100/80" />
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="h-20 rounded-2xl bg-stone-100/80" />
                  <div className="h-20 rounded-2xl bg-stone-100/80" />
                  <div className="h-20 rounded-2xl bg-stone-100/80" />
                </div>
              </div>
            ) : (
              <form onSubmit={saveSettings} className="space-y-6">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                    <label className="mb-2 block text-xs font-semibold text-stone-600">
                      Shop name
                    </label>
                    <input
                      type="text"
                      value={shopName}
                      onChange={(event) => setShopName(event.target.value)}
                      placeholder="Enter shop name"
                      maxLength={100}
                      disabled={formDisabled}
                      className="h-11 w-full rounded-xl border border-stone-200/80 bg-white px-3 text-sm text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-stone-400 focus:ring-4 focus:ring-stone-900/5 disabled:cursor-not-allowed disabled:bg-stone-100"
                    />
                    <p className="mt-2 text-[11px] leading-4 text-stone-400">
                      Used as the shop identity throughout the application.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                    <label className="mb-2 block text-xs font-semibold text-stone-600">
                      Low-stock threshold
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      step="1"
                      value={lowStockThreshold}
                      onChange={(event) =>
                        setLowStockThreshold(event.target.value)
                      }
                      disabled={formDisabled}
                      className="h-11 w-full rounded-xl border border-stone-200/80 bg-white px-3 text-sm text-stone-900 outline-none transition focus:border-stone-400 focus:ring-4 focus:ring-stone-900/5 disabled:cursor-not-allowed disabled:bg-stone-100"
                    />
                    <p className="mt-2 text-[11px] leading-4 text-stone-400">
                      Products at or below this quantity are treated as low
                      stock.
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <label className="mb-2 block text-xs font-semibold text-stone-600">
                    Receipt footer
                  </label>
                  <textarea
                    value={receiptFooter}
                    onChange={(event) => setReceiptFooter(event.target.value)}
                    placeholder="Message shown at the bottom of receipts"
                    maxLength={250}
                    rows={3}
                    disabled={formDisabled}
                    className="w-full resize-none rounded-xl border border-stone-200/80 bg-white px-3 py-3 text-sm text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-stone-400 focus:ring-4 focus:ring-stone-900/5 disabled:cursor-not-allowed disabled:bg-stone-100"
                  />
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <p className="text-[11px] text-stone-400">
                      This message appears at the bottom of receipts.
                    </p>
                    <span className="shrink-0 text-[11px] font-medium text-stone-400">
                      {receiptFooter.length}/250
                    </span>
                  </div>
                </div>

                <div>
                  <div className="mb-3">
                    <div className="text-xs font-semibold text-stone-700">
                      Receipt information
                    </div>
                    <div className="mt-1 text-[11px] text-stone-400">
                      Choose which sale details are displayed on receipts.
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-3">
                    <SettingsToggle
                      label="Show staff"
                      description="Display the staff member on receipts."
                      checked={receiptShowStaff}
                      onChange={setReceiptShowStaff}
                      disabled={formDisabled}
                    />
                    <SettingsToggle
                      label="Show payment method"
                      description="Display Cash, MoMo, or another method."
                      checked={receiptShowPayment}
                      onChange={setReceiptShowPayment}
                      disabled={formDisabled}
                    />
                    <SettingsToggle
                      label="Show date and time"
                      description="Display when the sale was completed."
                      checked={receiptShowDatetime}
                      onChange={setReceiptShowDatetime}
                      disabled={formDisabled}
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-3 border-t border-stone-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[11px] leading-5 text-stone-400">
                    Changes apply after they are saved.
                  </p>
                  <button
                    type="submit"
                    disabled={formDisabled}
                    className="min-h-11 rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-emerald-800 active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {settingsSaving ? "Saving settings..." : "Save Shop Settings"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <div className="border-b border-stone-200 bg-white px-5 py-5 sm:px-6">
            <div className="flex items-start gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
                  Phone security
                </div>
                <h3 className="mt-1 text-lg font-semibold text-stone-950">
                  Face ID and passkey access
                </h3>
                <p className="mt-1 text-xs leading-5 text-stone-500">
                  Use the security built into the iPhone for faster owner sign-in.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6">
            {passkeyError && (
              <div className="mb-4 rounded-2xl border border-red-200 bg-red-50/85 p-3.5">
                <p className="text-xs font-semibold text-red-700">
                  {passkeyError}
                </p>
              </div>
            )}

            {passkeySuccess && (
              <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50/85 p-3.5">
                <p className="text-xs font-semibold text-emerald-700">
                  {passkeySuccess}
                </p>
              </div>
            )}

            <div className="flex flex-col gap-5 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="max-w-2xl">
                <div className="text-sm font-semibold text-stone-900">
                  Sign in with Face ID
                </div>
                <p className="mt-1.5 text-xs leading-5 text-stone-500">
                  Register a passkey on this iPhone so the owner can use Face
                  ID instead of entering the shop password each time.
                </p>
                <p className="mt-2 text-[11px] leading-5 text-stone-400">
                  Your biometric information stays on the iPhone. My Shop only
                  stores the passkey credential needed to verify the sign-in.
                </p>
              </div>

              <button
                type="button"
                onClick={enableFaceID}
                disabled={passkeyLoading}
                className="min-h-11 shrink-0 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-emerald-800 active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {passkeyLoading ? "Setting up Face ID..." : "Enable Face ID"}
              </button>
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
          <div className="border-b border-stone-200 bg-white px-5 py-5 sm:px-6">
            <div className="flex items-start gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
                  Account security
                </div>
                <h3 className="mt-1 text-lg font-semibold text-stone-950">
                  Change owner password
                </h3>
                <p className="mt-1 text-xs leading-5 text-stone-500">
                  Update the password used for owner account sign-in.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6">
            {passwordError && (
              <div className="mb-4 rounded-2xl border border-red-200 bg-red-50/85 p-3.5">
                <p className="text-xs font-semibold text-red-700">
                  {passwordError}
                </p>
              </div>
            )}

            {passwordSuccess && (
              <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50/85 p-3.5">
                <p className="text-xs font-semibold text-emerald-700">
                  {passwordSuccess}
                </p>
              </div>
            )}

            <form onSubmit={changePassword} className="space-y-5">
              <div className="grid gap-4 md:grid-cols-3">
                <SettingsPasswordField
                  label="Current password"
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  placeholder="Current password"
                  autoComplete="current-password"
                />

                <SettingsPasswordField
                  label="New password"
                  value={newPassword}
                  onChange={setNewPassword}
                  placeholder="New password"
                  autoComplete="new-password"
                />

                <SettingsPasswordField
                  label="Confirm new password"
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  placeholder="New password again"
                  autoComplete="new-password"
                />
              </div>

              <div className="flex flex-col gap-3 border-t border-stone-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] leading-5 text-stone-400">
                  Use at least 6 characters and avoid reusing your current
                  password.
                </p>
                <button
                  type="submit"
                  disabled={passwordSaving}
                  className="min-h-11 rounded-xl border border-stone-200/80 bg-white px-6 py-3 text-sm font-semibold text-stone-800 shadow-sm transition hover:-translate-y-0.5 hover:bg-white active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {passwordSaving ? "Changing password..." : "Change Password"}
                </button>
              </div>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}

function ClearLogsButton({
  type,
  onCleared,
}: {
  type: "sales" | "expenses" | "stock" | "all";
  onCleared: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [verificationOpen, setVerificationOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [verificationError, setVerificationError] = useState("");

  const label =
    type === "sales"
      ? "sales history"
      : type === "expenses"
        ? "expense history"
        : type === "stock"
          ? "stock movement history"
          : "all activity history";

  const isIOS =
    typeof navigator !== "undefined" &&
    /iPhone|iPad|iPod/i.test(navigator.userAgent);

  const closeVerification = () => {
    if (busy) return;
    setVerificationOpen(false);
    setPassword("");
    setVerificationError("");
  };

  useEscapeKey(verificationOpen, closeVerification);

  const clearAfterVerification = async () => {
    const response = await fetch("/api/logs/clear", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ type }),
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(
        data.error || "Unable to clear logs."
      );
    }

    await onCleared();
    setVerificationOpen(false);
    setPassword("");
  };

  const verifyWithPassword = async () => {
    if (!password) {
      setVerificationError("Enter the owner password to continue.");
      return;
    }

    setBusy(true);
    setVerificationError("");

    try {
      // The server checks the password against the logged-in owner
      // and issues a one-time pass that the clear route requires.
      const verifyResponse = await fetch(
        "/api/auth/verify-action/password",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            password,
            purpose: "clear_logs",
          }),
        }
      );

      const verifyData = await verifyResponse.json();

      if (!verifyResponse.ok || !verifyData.success) {
        throw new Error(
          verifyData.error || "Password verification failed."
        );
      }

      await clearAfterVerification();
    } catch (error) {
      setVerificationError(
        error instanceof Error
          ? error.message
          : "Password verification failed."
      );
    } finally {
      setBusy(false);
    }
  };

  const verifyWithFaceID = async () => {
    setBusy(true);
    setVerificationError("");

    try {
      // Owner-only Face ID check. Does not sign in again; the server
      // issues a one-time pass that the clear route requires.
      const optionsResponse = await fetch(
        "/api/auth/verify-action/passkey",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ step: "options" }),
          cache: "no-store",
        }
      );

      const optionsData = await optionsResponse.json();

      if (!optionsResponse.ok || !optionsData.options) {
        throw new Error(
          optionsData.error ||
            "Unable to start Face ID verification."
        );
      }

      const authenticationResponse = await startAuthentication({
        optionsJSON: optionsData.options,
      });

      const verifyResponse = await fetch(
        "/api/auth/verify-action/passkey",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            step: "verify",
            purpose: "clear_logs",
            response: authenticationResponse,
          }),
        }
      );

      const verifyData = await verifyResponse.json();

      if (!verifyResponse.ok || !verifyData.success) {
        throw new Error(
          verifyData.error || "Face ID verification failed."
        );
      }

      await clearAfterVerification();
    } catch (error) {
      setVerificationError(
        error instanceof Error
          ? error.message
          : "Face ID verification was cancelled or failed."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setVerificationError("");
          setPassword("");
          setVerificationOpen(true);
        }}
        disabled={busy}
        className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-60"
      >
        {busy ? "Verifying..." : "Clear Logs"}
      </button>

      {verificationOpen && (
        <div className="modal-overlay fixed inset-0 z-[100] flex items-end justify-center bg-stone-950/35 p-3 sm:items-center sm:p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-logs-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
          >
            <div className="border-b border-stone-100 px-5 py-5 sm:px-6">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-red-500">
                Owner verification
              </div>
              <h3
                id="clear-logs-title"
                className="mt-1 text-lg font-semibold text-stone-950"
              >
                Clear {label}
              </h3>
              <p className="mt-1.5 text-xs leading-5 text-stone-500">
                This permanently removes the selected history. Verify that you
                are the owner before continuing.
              </p>
            </div>

            <div className="space-y-4 p-5 sm:p-6">
              {verificationError && (
                <div className="rounded-2xl border border-red-200 bg-red-50/90 p-3.5">
                  <p className="text-xs font-semibold leading-5 text-red-700">
                    {verificationError}
                  </p>
                </div>
              )}

              {isIOS ? (
                <div className="rounded-2xl border border-stone-200 bg-stone-50/80 p-4">
                  <p className="text-sm font-semibold text-stone-800">
                    Verify with Face ID
                  </p>
                  <p className="mt-1 text-xs leading-5 text-stone-500">
                    Face ID will be requested on this iPhone before the logs
                    can be cleared.
                  </p>

                  <button
                    type="button"
                    onClick={verifyWithFaceID}
                    disabled={busy}
                    className="mt-4 min-h-11 w-full rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {busy ? "Waiting for Face ID..." : "Verify with Face ID"}
                  </button>
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="clear-logs-owner-password"
                    className="mb-1.5 block text-xs font-semibold text-stone-600"
                  >
                    Owner password
                  </label>
                  <input
                    id="clear-logs-owner-password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !busy) {
                        void verifyWithPassword();
                      }
                    }}
                    placeholder="Enter owner password"
                    autoComplete="current-password"
                    autoFocus
                    disabled={busy}
                    className="h-11 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm outline-none transition focus:border-stone-400 focus:ring-2 focus:ring-stone-200 disabled:opacity-60"
                  />

                  <button
                    type="button"
                    onClick={verifyWithPassword}
                    disabled={busy || !password}
                    className="mt-4 min-h-11 w-full rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {busy ? "Verifying..." : "Verify and Clear Logs"}
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={closeVerification}
                disabled={busy}
                className="min-h-11 w-full rounded-xl border border-stone-200 bg-white px-5 py-3 text-sm font-semibold text-stone-600 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function SettingsToggle({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      disabled={disabled}
      className="flex w-full items-start justify-between gap-3 rounded-xl border border-stone-200 bg-white p-3 text-left transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span>
        <span className="block text-xs font-semibold text-stone-700">
          {label}
        </span>
        <span className="mt-1 block text-[11px] leading-4 text-stone-400">
          {description}
        </span>
      </span>

      <span
        className={`mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition ${
          checked ? "bg-emerald-600" : "bg-stone-200"
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-white shadow-sm transition ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </span>
    </button>
  );
}

function SettingsPasswordField({
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete: string;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-semibold text-stone-600">
        {label}
      </label>

      <input
        type="password"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="h-11 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm outline-none transition focus:border-stone-400"
      />
    </div>
  );
}
