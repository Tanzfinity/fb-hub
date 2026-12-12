// Taventra Hub · weather-sync Edge Function (Met Office Weather DataHub, Global Spot, free plan).
// Called by private.weather_queue() through pg_net with a job ID only, and deployed with JWT
// verification off: pg_net sends no token. The function trusts nothing in the request beyond
// that ID. It claims the job through public.weather_claim_job (a queued, unclaimed job less than
// 5 minutes old; service role only), which returns at most 40 sites with a Clock-in position.
// For each site it asks for the daily forecast, stores it (public.weather_store) and closes the
// job (public.weather_finish_job). A 429 ends the run as "rate_limited": the queue then waits
// until the next London day.
// The Met Office key is the Supabase secret MET_OFFICE_API_KEY. It is sent only in the apikey
// header to the Met Office and never logged. Logs hold the job ID, the outcome and counts only:
// never the key, coordinates or reply bodies.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";
import { parseDaily } from "../_shared/weather/parse.ts";

const ENDPOINT = "https://data.hub.api.metoffice.gov.uk/sitespecific/v0/point/daily";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_TIMEOUT_MS = 15_000;
const RUN_TIMEOUT_MS = 120_000;
const MAX_REPLY_BYTES = 1_000_000;

type Site = { location_id: string; latitude: number; longitude: number };
type Outcome = "ok" | "partial" | "rate_limited" | "no_key" | "fault";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

function serviceKey(): string | undefined {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    return keys.default ?? Object.values(keys)[0];
  } catch {
    return undefined;
  }
}

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const log = (fields: Record<string, unknown>) => console.log(JSON.stringify(fields));

async function forecast(site: Site, apiKey: string, deadline: AbortSignal) {
  const url = new URL(ENDPOINT);
  url.searchParams.set("latitude", site.latitude.toFixed(4));
  url.searchParams.set("longitude", site.longitude.toFixed(4));
  url.searchParams.set("excludeParameterMetadata", "true");
  const res = await fetch(url, {
    headers: { apikey: apiKey, accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), deadline]),
  });
  if (!res.ok) {
    await res.body?.cancel();
    return { status: res.status, days: null };
  }
  const text = await res.text();
  if (text.length > MAX_REPLY_BYTES) return { status: 413, days: null };
  const body = JSON.parse(text);
  const days = parseDaily(body);
  // Wind field names are not confirmed: when no day has wind, log the reply's field names
  // (names only, never values or the key) so they can be checked.
  if (days.length && days.every((d) => d.wind === null && d.gust === null)) {
    const series = body?.features?.[0]?.properties?.timeSeries;
    const names = new Set<string>();
    if (Array.isArray(series)) {
      for (const e of series)
        if (e && typeof e === "object") Object.keys(e).forEach((k) => names.add(k));
    }
    log({ wind: "missing", fields: [...names].sort() });
  }
  return { status: res.status, days };
}

async function sync(db: SupabaseClient, jobId: string, sites: Site[]): Promise<void> {
  const apiKey = Deno.env.get("MET_OFFICE_API_KEY");
  let outcome: Outcome;
  let stored = 0;
  let failed = 0;
  if (!apiKey) {
    outcome = "no_key";
  } else {
    const deadline = AbortSignal.timeout(RUN_TIMEOUT_MS);
    let limited = false;
    for (const site of sites) {
      try {
        const { status, days } = await forecast(site, apiKey, deadline);
        if (status === 429) {
          limited = true;
          break;
        }
        if (!days || days.length === 0) {
          failed++;
          continue;
        }
        const { error } = await db.rpc("weather_store", {
          p_job: jobId,
          p_location: site.location_id,
          p_days: days,
        });
        if (error) failed++;
        else stored++;
      } catch {
        failed++;
        if (deadline.aborted) break;
      }
    }
    outcome = limited ? "rate_limited" : failed === 0 ? "ok" : stored > 0 ? "partial" : "fault";
  }
  const { error } = await db.rpc("weather_finish_job", { p_job: jobId, p_outcome: outcome });
  log({ job: jobId, outcome, sites: sites.length, stored, failed, recorded: !error });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "method" });
  const key = serviceKey();
  const url = Deno.env.get("SUPABASE_URL");
  if (!key || !url) return reply(503, { error: "not_configured" });

  let id: unknown;
  try {
    id = (await req.json())?.job_id;
  } catch {
    return reply(400, { error: "body" });
  }
  if (typeof id !== "string" || !UUID.test(id)) return reply(400, { error: "id" });
  const jobId = id;

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc("weather_claim_job", { p_job: jobId });
  if (error) {
    log({ job: jobId, outcome: "claim_failed", sqlstate: error.code ?? null });
    return reply(500, { error: "claim" });
  }
  if (!Array.isArray(data)) return reply(200, { skipped: true });
  // An empty claim is either no open job or no sites; close it either way (a no-op if not ours).
  const sites = data as Site[];

  const work = sync(db, jobId, sites).catch(async () => {
    log({ job: jobId, outcome: "crashed" });
    await db.rpc("weather_finish_job", { p_job: jobId, p_outcome: "fault" }).then(
      () => undefined,
      () => undefined,
    );
  });
  if (typeof EdgeRuntime !== "undefined") {
    EdgeRuntime.waitUntil(work);
    return reply(202, { accepted: true });
  }
  await work;
  return reply(200, { done: true });
});
