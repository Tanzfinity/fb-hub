/**
 * Content Security Policy, built per request in src/proxy.ts with a fresh nonce.
 * Scripts run only with that nonce (Next.js adds it to its own scripts), and
 * 'strict-dynamic' lets those scripts load the app's chunks. No inline scripts
 * without the nonce, so injected <script> tags and inline handlers are blocked.
 * Styles keep 'unsafe-inline': React style attributes need it, and CSS cannot run code.
 */
export function buildCsp(
  nonce: string,
  isDev: boolean,
  requestOrigin?: string,
  /** Websites that may show the page in a frame; only the spa booking screen passes any. */
  frameAncestors: string[] = [],
): string {
  // A production build served over plain http on this machine (local checks and e2e tests)
  // has no https to upgrade to; everywhere else, including Vercel, keeps the upgrade.
  const localHttp =
    !!requestOrigin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(requestOrigin);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const supabaseOrigin = supabaseUrl ? new URL(supabaseUrl).origin : "";
  const supabaseWs = supabaseOrigin.replace(/^https:/, "wss:");
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${supabaseOrigin}`.trim(),
    "font-src 'self' data:",
    `connect-src 'self' ${supabaseOrigin} ${supabaseWs}`.trim(),
    "worker-src 'self'",
    "manifest-src 'self'",
    `frame-ancestors ${frameAncestors.join(" ") || "'none'"}`,
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    // Production only: any stray http:// asset is fetched over https instead.
    ...(isDev || localHttp ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/** A new random nonce (base64 of 16 random bytes). */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}
