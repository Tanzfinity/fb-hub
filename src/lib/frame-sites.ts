/**
 * The websites that may show a business's booking or enquiry form, for src/proxy.ts. Kept for a minute, so a
 * busy website does not ask the database on every view. When the database does not answer, the last good
 * list is used for ten minutes; with none, nobody may.
 */
const SITE = /^https:\/\/[a-z0-9.-]+(?::\d{2,5})?$/;
const KEEP_MS = 60_000;
const STALE_MS = 10 * 60_000;
const RETRY_MS = 5000;
const MAX = 500;
const kept = new Map<string, { until: number; good: number; sites: string[] }>();

/** Each form asks its own function; a spa and an events page may share a name. */
const ASK = { spa: "spa_public_frame", events: "ev_public_frame" } as const;
export type FramedForm = keyof typeof ASK;

export const forgetFrameSites = () => kept.clear();

export async function frameSites(
  form: FramedForm,
  slug: string,
  now = Date.now(),
): Promise<string[]> {
  const name = `${form}/${slug}`;
  const known = kept.get(name);
  if (known && known.until > now) return known.sites;
  const keep = (sites: string[], until: number, good: number) => {
    if (kept.size >= MAX) kept.clear();
    kept.set(name, { until, good, sites });
    return sites;
  };
  const noAnswer = () => {
    const usable = known !== undefined && now - known.good < STALE_MS;
    return keep(usable ? known.sites : [], now + RETRY_MS, usable ? known.good : -Infinity);
  };
  try {
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/${ASK[form]}`, {
      method: "POST",
      headers: { apikey: key, "content-type": "application/json" },
      body: JSON.stringify({ p_slug: slug }),
      signal: AbortSignal.timeout(2000),
      cache: "no-store",
    });
    const list: unknown = res.ok ? await res.json() : null;
    if (!Array.isArray(list)) return noAnswer();
    // these go into a security header: only plain addresses, whatever the answer holds
    const sites = list.filter((s): s is string => typeof s === "string" && SITE.test(s));
    return keep(sites, now + KEEP_MS, now);
  } catch {
    return noAnswer();
  }
}
