// Taventra Hub · clock-photo Edge Function (clock-in tablet photos).
// Deployed with JWT verification off: neither the tablet's server action nor pg_net holds a user
// token. The function trusts nothing in a request beyond what the database confirms.
//
//  * Upload: POST, body = the JPEG, header x-clock-ticket = the one-time ticket from
//    public.kiosk_clock. The ticket is claimed through public.clock_photo_claim (single use, two
//    minutes; service role only), which also gives the storage path. Anything else gets 400/403.
//  * Purge: POST {"mode":"purge"} (daily, from pg_cron). Deletes photos older than 60 days, listed
//    by public.clock_photos_expired, and marks them deleted. Harmless if anyone else calls it.
// Logs hold outcomes and counts only: never tickets, paths or names.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { MAX_PHOTO_BYTES, checkPhoto, isTicket } from "../_shared/clock-photo/check.ts";

const BUCKET = "clock-photos";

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

async function readCapped(req: Request, limit: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "method" });
  const url = Deno.env.get("SUPABASE_URL");
  const key = serviceKey();
  if (!url || !key) return reply(500, { error: "config" });
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const ticket = req.headers.get("x-clock-ticket");
  if (ticket === null && (req.headers.get("content-type") ?? "").startsWith("application/json")) {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return reply(400, { error: "bad_request" });
    }
    if ((body as { mode?: unknown })?.mode !== "purge") return reply(400, { error: "bad_request" });
    let removed = 0;
    for (let round = 0; round < 10; round++) {
      const { data, error } = await db.rpc("clock_photos_expired", { p_limit: 100 });
      if (error) {
        log({ fn: "clock-photo", mode: "purge", outcome: "list_failed" });
        return reply(500, { error: "list_failed" });
      }
      const rows = (data ?? []) as { id: string; path: string }[];
      if (rows.length === 0) break;
      const { error: rmError } = await db.storage.from(BUCKET).remove(rows.map((r) => r.path));
      if (rmError) {
        log({ fn: "clock-photo", mode: "purge", outcome: "remove_failed" });
        return reply(500, { error: "remove_failed" });
      }
      const { error: markError } = await db.rpc("clock_photos_mark_purged", {
        p_ids: rows.map((r) => r.id),
      });
      if (markError) {
        log({ fn: "clock-photo", mode: "purge", outcome: "mark_failed" });
        return reply(500, { error: "mark_failed" });
      }
      removed += rows.length;
      if (rows.length < 100) break;
    }
    log({ fn: "clock-photo", mode: "purge", outcome: "ok", removed });
    return reply(200, { removed });
  }

  if (!isTicket(ticket)) return reply(400, { error: "bad_ticket" });
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_PHOTO_BYTES)
    return reply(413, { error: "too_large" });
  const bytes = await readCapped(req, MAX_PHOTO_BYTES);
  if (bytes === null) return reply(413, { error: "too_large" });
  const problem = checkPhoto(bytes);
  if (problem) return reply(problem === "too_large" ? 413 : 400, { error: problem });

  const { data: claim, error: claimError } = await db.rpc("clock_photo_claim", {
    p_ticket: ticket,
  });
  if (claimError) {
    log({ fn: "clock-photo", mode: "upload", outcome: "claim_failed" });
    return reply(500, { error: "claim_failed" });
  }
  if (!claim) return reply(403, { error: "ticket_used_or_expired" });
  const { id, path } = claim as { id: string; path: string };
  const { error: upError } = await db.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
  if (upError) {
    log({ fn: "clock-photo", mode: "upload", outcome: "upload_failed" });
    return reply(500, { error: "upload_failed" });
  }
  const { error: storedError } = await db.rpc("clock_photo_stored", { p_id: id });
  if (storedError) {
    log({ fn: "clock-photo", mode: "upload", outcome: "stored_failed" });
    return reply(500, { error: "stored_failed" });
  }
  log({ fn: "clock-photo", mode: "upload", outcome: "ok", bytes: bytes.byteLength });
  return reply(200, { ok: true });
});
