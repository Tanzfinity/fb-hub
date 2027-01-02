// Taventra Hub · fin-accounts Edge Function: a company's accounting software. NOT DEPLOYED (01/01/2027).
//
// The web app calls it with the person's own session: start, return, check, tell_ended, splits, read, send. It asks Supabase itself
// who the session belongs to. private.fin_link_night() calls it through pg_net with "nightly", and private.fin_send_round() with "sending", and the id of a job, as pms-sync is
// called: pg_net sends no token, so deploy it with JWT verification OFF. An id works once and for 5 minutes (fin_link_claim
// and fin_send_open, service role only); any other does nothing. The night is answered at once (pg_net waits 5 seconds) and read afterwards.
// What it does is in ../_shared/fin-accounts/handler.ts, where it is tested.
//
// Secrets the owner saves in Supabase, never in code or chat: XERO_CLIENT_ID, XERO_CLIENT_SECRET and SITE_URL (the https
// address of the app, which Xero must know with /api/finance/accounts/return). Without them nobody can sign in to Xero.
// The switches are in the database (private.fin_link_off): integrations_enabled, the provider, the practice switch, Finance,
// the business's own. All are off until the owner switches them on (docs/ACTIVATION.md §9).
//
// Type-checked and run under Deno 2.9.10 against the practice Xero (02/01/2027), never on Supabase. Check the bundle with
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

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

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
    asUser: (token): Rpc => {
      const mine = createClient(url, anon, {
        ...options,
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      return async (name, args) => await mine.rpc(name, args);
    },
    asService: (): Rpc => async (name, args) => await service.rpc(name, args),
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
    photo: async (path) => {
      const { data, error } = await service.storage.from("bill-files").download(path);
      if (error) {
        const status = (error as { originalError?: { status?: number } }).originalError?.status;
        if (status === 400 || status === 404) return null;
        throw new Error("storage");
      }
      return { type: data.type, bytes: new Uint8Array(await data.arrayBuffer()) };
    },
    later: typeof EdgeRuntime === "undefined" ? undefined : (work) => EdgeRuntime!.waitUntil(work),
    log: (fields) => console.log(JSON.stringify(fields)),
  });
});
