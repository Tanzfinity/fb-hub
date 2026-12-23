// Taventra Hub · spa-pay Edge Function (card payments for online spa bookings, through Stripe).
// Deployed with JWT verification off: Stripe and the app's server hold no user token. What each
// caller must prove instead is in ../_shared/spa-pay/handler.ts.
// Secrets: STRIPE_SECRET_KEY (refused unless it is a test key) and STRIPE_WEBHOOK_SECRET.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { handle } from "../_shared/spa-pay/handler.ts";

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

Deno.serve((req) => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = serviceKey();
  if (!url || !key) return new Response('{"error":"not_configured"}', { status: 500 });
  return handle(req, {
    stripeKey: Deno.env.get("STRIPE_SECRET_KEY"),
    webhookSecret: Deno.env.get("STRIPE_WEBHOOK_SECRET"),
    db: createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }),
    fetch,
    now: () => Math.floor(Date.now() / 1000),
    log: (fields) => console.log(JSON.stringify(fields)),
  });
});
