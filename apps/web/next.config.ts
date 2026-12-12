import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// One .env at the repo root serves both apps.
const rootEnv = path.join(import.meta.dirname, "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const isDev = process.env.NODE_ENV !== "production";

/** Daily (video calls): its call code, signalling and media servers. */
const daily = "https://*.daily.co https://*.dailywebrtc.com https://*.dailywebrtc.net";
const dailySockets = "wss://*.daily.co wss://*.dailywebrtc.com wss://*.dailywebrtc.net";

/** Security headers on every page. Outside sources: Turnstile, Stripe's card form and Daily. */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://challenges.cloudflare.com https://js.stripe.com ${daily}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' https://api.stripe.com ${daily} https://*.pluot.blue ${dailySockets}${isDev ? " ws:" : ""}`,
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src https://challenges.cloudflare.com https://js.stripe.com https://hooks.stripe.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  transpilePackages: ["@gal/shared"],
  // No page uses next/image, so the image optimiser endpoint is switched off: less to attack.
  images: { unoptimized: true },
  experimental: {
    // Above the API's 10 MB upload limit, so the API can refuse a big file with its own message.
    proxyClientMaxBodySize: "12mb",
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
        ],
      },
    ];
  },
  // The browser only ever talks to this site. /api/* is passed on to the NestJS API.
  async rewrites() {
    const api = (process.env.API_URL ?? "http://127.0.0.1:8131").replace(/\/$/, "");
    return [
      { source: "/api/:path*", destination: `${api}/api/:path*` },
      // Live updates (Socket.IO). In production nginx sends this straight to the API.
      { source: "/socket.io", destination: `${api}/socket.io` },
    ];
  },
};

export default nextConfig;
