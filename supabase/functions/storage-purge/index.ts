// Taventra Hub · storage-purge Edge Function.
// Deletes storage files the database has queued for deletion (private.storage_purge_queue): staff
// documents past their retention period or removed by an HR manager. Storage files cannot be
// deleted from SQL, so the daily pg_cron job asks this function to do it.
// Deployed with JWT verification off (pg_net holds no user token). It takes no input: it only
// deletes what public.storage_purge_due lists (service role only, never a file a record still
// refers to), so calling it early is harmless.
// Logs hold outcomes and counts only: never paths or names.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const BATCH = 100;
const ROUNDS = 20;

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
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  const url = Deno.env.get("SUPABASE_URL");
  const key = serviceKey();
  if (!url || !key) return reply(500, { error: "config" });
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  let removed = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const { data, error } = await db.rpc("storage_purge_due", { p_limit: BATCH });
    if (error) {
      log({ fn: "storage-purge", outcome: "list_failed" });
      return reply(500, { error: "list_failed" });
    }
    const rows = (data ?? []) as { id: number; bucket_id: string; path: string }[];
    if (rows.length === 0) break;
    const byBucket = new Map<string, { ids: number[]; paths: string[] }>();
    for (const r of rows) {
      const group = byBucket.get(r.bucket_id) ?? { ids: [], paths: [] };
      group.ids.push(r.id);
      group.paths.push(r.path);
      byBucket.set(r.bucket_id, group);
    }
    for (const [bucket, group] of byBucket) {
      // Removing a file that is already gone is not an error for the Storage API.
      const { error: rmError } = await db.storage.from(bucket).remove(group.paths);
      if (rmError) {
        log({ fn: "storage-purge", outcome: "remove_failed" });
        return reply(500, { error: "remove_failed" });
      }
      const { error: doneError } = await db.rpc("storage_purge_done", { p_ids: group.ids });
      if (doneError) {
        log({ fn: "storage-purge", outcome: "mark_failed" });
        return reply(500, { error: "mark_failed" });
      }
      removed += group.ids.length;
    }
    if (rows.length < BATCH) break;
  }
  log({ fn: "storage-purge", outcome: "ok", removed });
  return reply(200, { removed });
});
