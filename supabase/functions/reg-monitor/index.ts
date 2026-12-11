// Taventra Hub · reg-monitor Edge Function (Regulatory Intelligence, spec §7).
// Called by private.reg_queue_checks() through pg_net with a job ID only, and deployed with JWT
// verification off: pg_net sends no token. Nothing in the request is trusted beyond that ID. The
// job is claimed through public.reg_claim_job (a queued, unclaimed job less than 10 minutes old;
// service role only), which returns the source or Library item and the hosts it may fetch.
// A caller with an ID but no claimable job gets {skipped: true} and nothing happens.
// A claimed job is answered at once (pg_net waits 5 seconds) and run in the background: each
// request has 20 seconds, 2 MB and the allow-list (safeFetch); the whole run stops fetching after
// 2 minutes, well inside the 15 minutes the database keeps a claimed job open.
// Logs hold the job ID, the outcome and counts only, never page content. SUPABASE_URL and the
// service key are provided by Supabase; no other secret is used.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { runJob, type ClaimedJob, type Rpc } from "../_shared/regulatory/run-job.ts";
import { safeFetch } from "../_shared/regulatory/safe-fetch.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
  const { data, error } = await db.rpc("reg_claim_job", { p_job: jobId });
  if (error) {
    log({ job: jobId, outcome: "claim_failed", sqlstate: error.code ?? null });
    return reply(500, { error: "claim" });
  }
  if (!data || typeof data !== "object") return reply(200, { skipped: true });
  const job = data as ClaimedJob;

  const deadline = Date.now() + RUN_TIMEOUT_MS;
  const rpc: Rpc = async (fn, args) => {
    const { data, error } = await db.rpc(fn, args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  };
  const work = runJob(job, {
    fetch: (u, allow, opts) =>
      Date.now() > deadline
        ? Promise.resolve({ error: "timeout" as const })
        : safeFetch(u, allow, {
            ...opts,
            timeoutMs: Math.max(1, Math.min(20_000, deadline - Date.now())),
          }),
    rpc,
    now: () => new Date(),
    sleep: (ms: number) =>
      new Promise<void>((resolve) =>
        setTimeout(resolve, Math.min(ms, Math.max(0, deadline - Date.now()))),
      ),
  }).then(
    (out) => log({ job: jobId, kind: job.kind, ...out }),
    () => log({ job: jobId, outcome: "crashed" }),
  );
  if (typeof EdgeRuntime !== "undefined") {
    EdgeRuntime.waitUntil(work);
    return reply(202, { accepted: true });
  }
  await work;
  return reply(200, { done: true });
});
