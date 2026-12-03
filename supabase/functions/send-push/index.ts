// Taventra Hub · send-push Edge Function (Web Push).
// Called by the notifications_queue_push database trigger with a notification ID
// only. It reads the notification itself, claims it (each one is pushed at most
// once, and only within 10 minutes of being created), and sends the title to the
// recipient's registered devices. Expired devices are removed.
// Secrets: VAPID_PRIVATE_KEY (Edge Function secret, entered by the owner).
// SUPABASE_URL and the service key are provided by Supabase and never leave it.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const VAPID_PUBLIC_KEY =
  "BF1bmRHAK6tnfa5UX304evbZbmNEd-x39EEOs-s2vJZ3hF3su7CUcGITpPsCB5GPmDLAju3O-pntx4qpl3VCVjc";
const VAPID_SUBJECT = "https://fb-hub-eight.vercel.app";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "method" });
  const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY");
  const key = serviceKey();
  const url = Deno.env.get("SUPABASE_URL");
  if (!vapidPrivate || !key || !url) return reply(503, { error: "not_configured" });

  let id: unknown;
  try {
    id = (await req.json())?.notification_id;
  } catch {
    return reply(400, { error: "body" });
  }
  if (typeof id !== "string" || !UUID.test(id)) return reply(400, { error: "id" });

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: n, error } = await db
    .from("notifications")
    .update({ pushed_at: new Date().toISOString() })
    .eq("id", id)
    .is("pushed_at", null)
    .gte("created_at", tenMinutesAgo)
    .select("id, recipient_id, kind, title, link")
    .maybeSingle();
  if (error) return reply(500, { error: "claim" });
  if (!n) return reply(200, { sent: 0 });

  const { data: subs } = await db
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", n.recipient_id);
  if (!subs?.length) return reply(200, { sent: 0 });

  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, vapidPrivate);
  // Lock screens can be seen by others, so only the title is sent; details open in the app.
  const payload = JSON.stringify({ title: n.title, url: n.link ?? "/", tag: n.id });
  const urgent = n.kind === "incident.reported_urgent";
  let sent = 0;
  const gone: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 6 * 3600, urgency: urgent ? "high" : "normal" },
        );
        sent += 1;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) gone.push(s.id);
      }
    }),
  );
  if (gone.length) await db.from("push_subscriptions").delete().in("id", gone);
  if (sent) {
    await db
      .from("push_subscriptions")
      .update({ last_used_at: new Date().toISOString() })
      .eq("user_id", n.recipient_id);
  }
  return reply(200, { sent, removed: gone.length });
});
