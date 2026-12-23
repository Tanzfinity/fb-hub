// Taventra Hub · spa-pay: everything the Edge Function does, apart from reading its settings.
// Trusts nothing in a request beyond what the database or Stripe's signature confirms.
//  * {"action":"connect"}: a single-use ticket (public.spa_pay_connect_begin) → Stripe's sign-up page.
//  * A Stripe-Signature header: a message from Stripe.
// Logs hold ids, outcomes and Stripe's own codes: never names, tickets, tokens, keys or card details.
import { isTestKey, signedByStripe, stripe, StripeError, type Fetch } from "./stripe.ts";

export type Deps = {
  stripeKey: string | undefined;
  webhookSecret: string | undefined;
  db: {
    rpc(
      name: string,
      args: Record<string, unknown>,
    ): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
  };
  fetch: Fetch;
  /** Seconds since 1970. */
  now: () => number;
  log: (fields: Record<string, unknown>) => void;
};
type Ready = Deps & { stripeKey: string; webhookSecret: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT = /^acct_[A-Za-z0-9]{6,60}$/;
const MAX_BODY = 512 * 1024;

class DbError extends Error {
  constructor(
    readonly fn: string,
    readonly sqlstate: string,
  ) {
    super("db");
  }
}

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function rpc<T>(deps: Deps, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await deps.db.rpc(name, args);
  if (error) throw new DbError(name, error.code ?? "");
  return data as T;
}

/** An address of our own app to come back to. Plain http only on the developer's own machine. */
function backAddress(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 500 || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.protocol === "https:") return url;
  return url.protocol === "http:" && url.hostname === "localhost" ? url : null;
}

type Account = { id: string; charges_enabled?: boolean };

async function connect(body: Record<string, unknown>, deps: Ready): Promise<Response> {
  const back = backAddress(body.back);
  if (typeof body.ticket !== "string" || !UUID.test(body.ticket) || !back) {
    return reply(400, { error: "body" });
  }
  const [spa] = await rpc<
    { location_id: string; business_name: string; stripe_account: string | null }[]
  >(deps, "spa_pay_connect_claim", { p_ticket: body.ticket });
  if (!spa) return reply(403, { error: "ticket" });

  let account = spa.stripe_account;
  if (account) {
    const now = await stripe<Account>(deps, "GET", `/v1/accounts/${account}`);
    if (now.charges_enabled === true) {
      await rpc(deps, "spa_pay_account_state", { p_account: account, p_charges_enabled: true });
      return reply(200, { ready: true });
    }
  } else {
    // The business is the seller: it has Stripe's full dashboard, pays Stripe's fees and answers for its own losses.
    const made = await stripe<Account>(deps, "POST", "/v1/accounts", {
      idempotencyKey: `account:${spa.location_id}`,
      form: {
        country: "GB",
        "business_profile[name]": spa.business_name,
        "controller[stripe_dashboard][type]": "full",
        "controller[fees][payer]": "account",
        "controller[losses][payments]": "stripe",
        "controller[requirement_collection]": "stripe",
      },
    });
    account = await rpc<string>(deps, "spa_pay_account_save", {
      p_location: spa.location_id,
      p_account: made.id,
      p_charges_enabled: made.charges_enabled === true,
    });
  }
  const link = await stripe<{ url: string }>(deps, "POST", "/v1/account_links", {
    // each press needs a fresh page, so the ticket is the key
    idempotencyKey: `link:${body.ticket}`,
    form: {
      account,
      type: "account_onboarding",
      return_url: `${back.href}?stripe=back`,
      refresh_url: `${back.href}?stripe=again`,
    },
  });
  return reply(200, { url: link.url });
}

type StripeEvent = { id?: unknown; type?: unknown; account?: unknown; livemode?: unknown };

async function message(body: string, signature: string, deps: Ready): Promise<Response> {
  if (!(await signedByStripe(body, signature, deps.webhookSecret, deps.now()))) {
    return reply(400, { error: "signature" });
  }
  const event = JSON.parse(body) as StripeEvent;
  if (event.livemode !== false || typeof event.account !== "string" || !ACCOUNT.test(event.account))
    return reply(200, { ignored: true });
  switch (event.type) {
    case "account.updated": {
      // messages can arrive late or out of order, so Stripe is asked how things stand now
      const now = await stripe<Account>(deps, "GET", `/v1/accounts/${event.account}`);
      await rpc(deps, "spa_pay_account_state", {
        p_account: event.account,
        p_charges_enabled: now.charges_enabled === true,
      });
      return reply(200, { ok: true });
    }
    case "account.application.deauthorized":
      await rpc(deps, "spa_pay_account_state", {
        p_account: event.account,
        p_charges_enabled: null,
      });
      return reply(200, { ok: true });
    default:
      return reply(200, { ignored: true });
  }
}

export async function handle(req: Request, given: Deps): Promise<Response> {
  if (req.method !== "POST") return reply(405, { error: "method" });
  if (!isTestKey(given.stripeKey) || !given.webhookSecret) {
    given.log({ fn: "spa-pay", outcome: "not_configured" });
    return reply(500, { error: "not_configured" });
  }
  const deps = given as Ready;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY)
    return reply(413, { error: "size" });
  const text = await req.text();
  if (text.length > MAX_BODY) return reply(413, { error: "size" });
  const signature = req.headers.get("stripe-signature");
  let action = "message";
  try {
    if (signature !== null) return await message(text, signature, deps);
    let body: Record<string, unknown>;
    try {
      body = Object(JSON.parse(text));
    } catch {
      return reply(400, { error: "body" });
    }
    action = String(body.action).slice(0, 20);
    if (action === "connect") return await connect(body, deps);
    return reply(400, { error: "action" });
  } catch (e) {
    if (e instanceof StripeError) {
      deps.log({
        fn: "spa-pay",
        action,
        outcome: "stripe",
        status: e.status,
        type: e.type,
        code: e.code,
      });
      return reply(502, { error: "stripe" });
    }
    if (e instanceof DbError) {
      deps.log({ fn: "spa-pay", action, outcome: "db", rpc: e.fn, sqlstate: e.sqlstate });
      return reply(500, { error: "db" });
    }
    deps.log({ fn: "spa-pay", action, outcome: "failed", name: e instanceof Error ? e.name : "" });
    return reply(502, { error: "failed" });
  }
}
