// Taventra Hub · fin-accounts Edge Function: a company's accounting software. NOT DEPLOYED (01/01/2027).
//
// The web app calls it with the person's own session: start, return, check, tell_ended, splits, read.
// Deploy it with JWT verification on; it also asks Supabase itself who the session belongs to. The service key is the nightly
// schedule's: it may start the reading (nightly) and nothing that is a person's. What it does is in ../_shared/fin-accounts/handler.ts, where it is tested.
//
// Secrets the owner saves in Supabase, never in code or chat: XERO_CLIENT_ID, XERO_CLIENT_SECRET and SITE_URL (the https
// address of the app, which Xero must know with /api/finance/accounts/return). Without them nobody can sign in to Xero.
// The switches are in the database (private.fin_link_off): integrations_enabled, the provider, the practice switch, Finance,
// the business's own. All are off until the owner switches them on (docs/ACTIVATION.md §9).
//
// Not verified under Deno or on Supabase: this repository has no Deno toolchain. Check the bundle with
// `supabase functions serve` before a deployment, since it imports files outside supabase/functions.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { handleAccounts, type Rpc } from "../_shared/fin-accounts/handler.ts";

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
function publicKey(): string | undefined {
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    return keys.default ?? Object.values(keys)[0];
  } catch {
    return undefined;
  }
}

/** Compares digests, so the time taken says nothing about the key. */
async function sameKey(given: string, key: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all(
    [given, key].map((v) => crypto.subtle.digest("SHA-256", enc.encode(v))),
  );
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = serviceKey();
  const anon = publicKey();
  if (!url || !key || !anon)
    return new Response(JSON.stringify({ error: "not_configured" }), { status: 503 });
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const service = createClient(url, key, options);
  const id = Deno.env.get("XERO_CLIENT_ID");
  const secret = Deno.env.get("XERO_CLIENT_SECRET");
  return await handleAccounts(req, {
    user: async (token) => {
      const { data, error } = await service.auth.getUser(token);
      return error ? null : (data.user?.id ?? null);
    },
    isSchedule: (token) => sameKey(token, key),
    asUser: (token): Rpc => {
      const mine = createClient(url, anon, {
        ...options,
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      return (name, args) => mine.rpc(name, args);
    },
    asService: (): Rpc => (name, args) => service.rpc(name, args),
    xero: id && secret ? { clientId: id, clientSecret: secret } : null,
    siteUrl: Deno.env.get("SITE_URL") ?? null,
    transport: async ({ url, signal, ...init }) => {
      const answer = await fetch(url, {
        ...init,
        redirect: "error",
        signal: signal ?? AbortSignal.timeout(20_000),
      });
      return {
        status: answer.status,
        text: await answer.text(),
        headers: Object.fromEntries(answer.headers),
      };
    },
    log: (fields) => console.log(JSON.stringify(fields)),
  });
});
