/**
 * An address from the library, safe to link: https and on the same host as the item's
 * canonical (official) address, else null. Fetched content is untrusted (spec §12): nothing
 * else is ever rendered as a link.
 */
export function officialLink(url: string | null | undefined, canonicalUrl: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const home = new URL(canonicalUrl);
    if (u.protocol !== "https:" || home.protocol !== "https:") return null;
    if (u.host !== home.host) return null;
    return u.toString();
  } catch {
    return null;
  }
}
