import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// The Content-Security-Policy is set per request with a nonce in src/proxy.ts (src/lib/csp.ts).
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(self), microphone=(), geolocation=(self), payment=(), usb=(), serial=(), browsing-topics=()",
  },
  // Keeps other sites' windows from keeping a handle on ours (no pop-up sign-in is used).
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  // Cache Components is deliberately off for now: authenticated, per-tenant
  // pages are rendered dynamically so tenant data can never be cached and
  // served to another session. Revisit for marketing pages (see ARCHITECTURE.md).
  cacheComponents: false,
  // Never start a build from the previous build's saved work. Vercel restores `.next/cache`, and with
  // the Tailwind loader below Turbopack kept the previous stylesheet, so a release went out with new
  // pages and old colours (24/12/2026). Slower builds, always right.
  experimental: { turbopackFileSystemCacheForBuild: false },
  poweredByHeader: false,
  // The legal pages read docs/legal/drafts/*.md on the server (src/legal/documents.ts).
  outputFileTracingIncludes: {
    "/legal/*": ["./docs/legal/drafts/*.md"],
    "/legal/\\[slug\\]": ["./docs/legal/drafts/*.md"],
  },
  turbopack: {
    // Optional add-on of a spreadsheet dependency; not installed and never used.
    resolveAlias: { "@aws-sdk/client-s3": "./src/lib/empty-module.ts" },
    rules: {
      "*.css": {
        // CSS Modules must bypass this Tailwind loader rule so their class names are exported.
        condition: { not: { path: /\.module\.css$/ } },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Every page but the spa and events forms for websites, which src/proxy.ts limits to the
      // addresses the business has listed (this older header cannot hold a list).
      {
        source: "/((?!embed/(?:spa|events)/).*)",
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
      {
        // The phone's symbols (public/phone-icons): kept for a day, then checked in the background,
        // so a page on a slow phone does not ask about fifteen small pictures every time.
        source: "/phone-icons/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        ],
      },
      // The service worker must always be re-checked so fixes reach devices quickly.
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
