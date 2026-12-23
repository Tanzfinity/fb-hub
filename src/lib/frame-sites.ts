/**
 * The websites that may show a spa's booking screen, for src/proxy.ts. Kept for a minute, so a
 * busy website does not ask the database on every view. No answer means nobody may.
 */
const SITE = /^https:\/\/[a-z0-9.-]+(?::\d{2,5})?$/;
const KEEP_MS = 60_000;
const MAX = 500;
const kept = new Map<string, { until: number; sites: string[] }>();

export const forgetFrameSites = () => kept.clear();

export async function frameSites(slug: string, now = Date.now()): Promise<string[]> {
  const known = kept.get(slug);
  if (known && known.until > now) return known.sites;
  try {
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/spa_public_frame`,
      {
        method: "POST",
        headers: { apikey: key, "content-type": "application/json" },
        body: JSON.stringify({ p_slug: slug }),
        signal: AbortSignal.timeout(2000),
        cache: "no-store",
      },
    );
    const list: unknown = res.ok ? await res.json() : null;
    if (!Array.isArray(list)) return [];
    // these go into a security header: only plain addresses, whatever the answer holds
    const sites = list.filter((s): s is string => typeof s === "string" && SITE.test(s));
    if (kept.size >= MAX) kept.clear();
    kept.set(slug, { until: now + KEEP_MS, sites });
    return sites;
  } catch {
    return [];
  }
}
