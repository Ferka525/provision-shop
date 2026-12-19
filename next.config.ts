import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Tailscale addresses allowed to use the development server.
  allowedDevOrigins: [
    "100.94.88.9",
    "pc.tail56eaa9.ts.net",
  ],

  // Do not advertise the framework in every response.
  poweredByHeader: false,

  // Hide the round "N" development badge. It sat on top of the Home
  // tab on phones. Build and runtime errors are still shown.
  devIndicators: false,

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Nobody can load the shop inside a frame on another site
          // (protects against click-jacking).
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          // The shop never needs these. Face ID/passkeys are NOT blocked.
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
        ],
      },
      {
        // Shop data must never be cached by the browser or a proxy.
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default nextConfig;
