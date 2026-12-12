const HOST = /^[a-z0-9.-]+(:\d{1,5})?$/i;
const LOCAL = /^(localhost|127\.0\.0\.1)(:\d+)?$/i;

const first = (v: string | null) => v?.split(",")[0]?.trim() || null;

/**
 * The site address for links the app shows on screen (tablet link, clock-in QR, invite link):
 * the address the manager is using now, so the link always opens the same site. Falls back to
 * NEXT_PUBLIC_SITE_URL when the request has no usable host. Email links keep using the setting.
 */
export function originFrom(h: Headers, fallback: string): string {
  const host = first(h.get("x-forwarded-host")) ?? first(h.get("host"));
  if (!host || !HOST.test(host)) return fallback;
  const proto = first(h.get("x-forwarded-proto"));
  const scheme =
    proto === "http" || proto === "https" ? proto : LOCAL.test(host) ? "http" : "https";
  return `${scheme}://${host}`;
}
