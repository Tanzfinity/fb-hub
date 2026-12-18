// Taventra Hub · integrations-sync Edge Function — STUB, NOT DEPLOYED (08/12/2026).
//
// The mock-only integration sync worker (src/core/integrations/worker.ts). It runs with the
// service role because the web app deliberately has no service-role client (CLAUDE.md); the
// service key is provided by Supabase inside the function and never leaves it.
//
// What it does per call: refuse unless the deployment flag INTEGRATIONS_ENABLED is "true";
// ask the database whether the worker may run (integration_sync_worker_status: the
// integrations_enabled kill switch, integrations_allow_mocks and a mock provider switched on);
// claim at most 5 integration.sync.<mock provider> jobs through the job queue
// (integration_claim_sync_jobs → private.claim_jobs, 5-minute lease); run each job's sync run
// with the runner and the mock providers only (no network: the transport refuses every call);
// complete or fail the job. While any gate is shut it claims nothing and every job stays as
// it was.
//
// Who may call it: only a caller presenting the service key as its bearer token (a future
// pg_cron + pg_net schedule, like pms-sync's queue, or the owner by hand). Deploy it with JWT
// verification on. There is no schedule yet: scheduling it is an activation step
// (docs/ACTIVATION.md §1), after the owner deploys it.
//
// Schedule: every minute. A sync run can be claimed only for 5 minutes after it is due
// (integration_claim_run), so a slower schedule makes most runs miss their window; those runs
// are cancelled by integrations-sweep and their jobs retired (20261209410300), not left behind.
//
// Not verified under Deno or on Supabase: this repository has no Deno toolchain, and nothing is
// deployed. The worker it imports is plain TypeScript with explicit ".ts" imports and one npm
// package (zod, mapped in deno.json); it is covered by Vitest (worker.test.ts) and the SQL
// suite integrations_sync_jobs_test.sql. Check the bundle (`supabase functions serve`) before
// any deployment, since it imports files outside supabase/functions.
//
// Logs hold counts and codes only: never settings, credentials or records.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { readIntegrationFlags } from "../../../src/core/integrations/flags.ts";
import { rpcStore } from "../../../src/core/integrations/store.ts";
import { createSalesSink } from "../../../src/core/integrations/sales-sink.ts";
import { rpcSyncJobQueue, runSyncWorker } from "../../../src/core/integrations/worker.ts";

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

/** Compares digests, so the time taken says nothing about the key. */
async function sameKey(given: string, key: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(key)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "method" });
  const key = serviceKey();
  const url = Deno.env.get("SUPABASE_URL");
  if (!key || !url) return reply(503, { error: "not_configured" });
  const given = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!given || !(await sameKey(given, key))) return reply(401, { error: "unauthorised" });

  const flags = readIntegrationFlags({
    INTEGRATIONS_ENABLED: Deno.env.get("INTEGRATIONS_ENABLED"),
    INTEGRATIONS_PROVIDERS: Deno.env.get("INTEGRATIONS_PROVIDERS"),
    INTEGRATIONS_ALLOW_MOCKS: Deno.env.get("INTEGRATIONS_ALLOW_MOCKS"),
    // mocks need INTEGRATIONS_ALLOW_MOCKS=true here, as in a production build of the app
    NODE_ENV: "production",
  });
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const result = await runSyncWorker({
      queue: rpcSyncJobQueue(db),
      store: rpcStore(db),
      // till and hotel-system sales go to the sales store (integration_write_sales)
      sink: createSalesSink(db),
      flags,
      workerId: `integrations-sync:${crypto.randomUUID()}`,
      log: (line) => console.log(line),
    });
    if (result.status === "refused") return reply(200, { refused: result.reason });
    const { runs: _runs, ...counts } = result;
    return reply(200, counts);
  } catch {
    console.log(JSON.stringify({ scope: "integrations", event: "worker_crashed" }));
    return reply(500, { error: "worker" });
  }
});
