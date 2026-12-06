// Taventra Hub · pms-sync Edge Function (Hotel PMS: Guestline RezLynx).
// Called by private.pms_queue_sync() through pg_net with a job ID only, and deployed with JWT
// verification off: pg_net sends no token. The function trusts nothing in the request beyond
// that ID. It claims the job through public.pms_claim_job (a queued, unclaimed job less than
// 5 minutes old; service role only), which returns the connection and its password. A caller
// with an ID but no claimable job gets {skipped: true} and nothing happens.
// A claimed job is answered at once (pg_net waits 5 seconds) and synced in the background: the
// searches run with 20 seconds per request and 2 minutes in all, inside the platform's wall
// clock limit and well inside the 15 minutes the database allows a claimed job. The job is then
// written (pms_write_figures) or failed (pms_fail_job).
// Logs hold the job ID, the outcome and counts only: never bodies, credentials, session IDs or
// names. SUPABASE_URL and the service key are provided by Supabase; no other secret is used.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";
import { MAX_REPLY_BYTES, runSync, type ClaimedJob, type Post } from "../_shared/rezlynx/run.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_TIMEOUT_MS = 20_000;
const RUN_TIMEOUT_MS = 120_000;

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

/** Reads a reply body, refusing it as soon as it passes `limit` bytes. */
async function readCapped(res: Response, limit: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new Error("reply_too_large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** The real SOAP call: 20 s per request, and never past the run's deadline. */
const httpPost =
  (deadline: AbortSignal): Post =>
  async (url, action, body) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"${action}"` },
      body,
      redirect: "error",
      signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), deadline]),
    });
    const length = Number(res.headers.get("content-length") ?? "");
    if (Number.isFinite(length) && length > MAX_REPLY_BYTES) {
      await res.body?.cancel();
      throw new Error("reply_too_large");
    }
    return { status: res.status, text: await readCapped(res, MAX_REPLY_BYTES) };
  };

async function sync(db: SupabaseClient, jobId: string, job: ClaimedJob): Promise<void> {
  // "Today" is the claimed window's first day (London today when the job was claimed), so a
  // sync that runs past midnight still counts the same window it searched.
  const result = await runSync(
    job,
    httpPost(AbortSignal.timeout(RUN_TIMEOUT_MS)),
    job.window_start,
  );
  if (result.ok) {
    const { error } = await db.rpc("pms_write_figures", {
      p_job: jobId,
      p_days: result.days,
      p_partial: result.partial,
    });
    if (!error) {
      log({ job: jobId, outcome: result.partial ? "partial" : "ok", days: result.days.length });
      return;
    }
    log({ job: jobId, outcome: "write_failed", sqlstate: error.code ?? null });
    const { error: failError } = await db.rpc("pms_fail_job", { p_job: jobId, p_code: "fault" });
    if (failError) log({ job: jobId, outcome: "fail_failed", sqlstate: failError.code ?? null });
    return;
  }
  const { error } = await db.rpc("pms_fail_job", { p_job: jobId, p_code: result.code });
  log({ job: jobId, outcome: result.code, recorded: !error });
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
  const { data, error } = await db.rpc("pms_claim_job", { p_job: jobId });
  if (error) {
    log({ job: jobId, outcome: "claim_failed", sqlstate: error.code ?? null });
    return reply(500, { error: "claim" });
  }
  const row = Array.isArray(data) ? data[0] : undefined;
  if (!row) return reply(200, { skipped: true });

  const work = sync(db, jobId, row as ClaimedJob).catch(async () => {
    // e.g. the database could not be reached: try to close the job rather than leave it open
    log({ job: jobId, outcome: "crashed" });
    await db.rpc("pms_fail_job", { p_job: jobId, p_code: "fault" }).then(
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
