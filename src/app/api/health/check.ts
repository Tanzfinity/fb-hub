/**
 * Asks the database one trivial question. The answer is kept for 30 seconds and everybody who asks
 * meanwhile shares it, so this public address cannot be used to load the database.
 */
const KEEP_MS = 30_000;
let last: { until: number; ok: Promise<boolean> } | null = null;

export const forgetHealth = () => void (last = null);

export function databaseAnswers(now = Date.now()): Promise<boolean> {
  if (!last || last.until <= now) last = { until: now + KEEP_MS, ok: ask() };
  return last.ok;
}

async function ask(): Promise<boolean> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/health`, {
      method: "POST",
      headers: {
        apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        "content-type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    return res.ok && (await res.json()) === true;
  } catch {
    return false;
  }
}
