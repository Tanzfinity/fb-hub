// Taventra Hub · spa-pay: everything the Edge Function does, apart from reading its settings.
// Trusts nothing in a request beyond what the database or Stripe's signature confirms.
//  * {"action":"connect"}: a single-use ticket (public.spa_pay_connect_begin) → Stripe's sign-up page.
//  * {"action":"start"}: the guest's private link → Stripe's page for their card.
//  * {"action":"check"}: the guest's private link → asks Stripe how their page ended, in case its message was lost.
//  * {"action":"run"}: sends the fees and refunds that are waiting in the database (public.spa_pay_run_claim). The caller
//    says nothing about money: at most the id of one row to send now.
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
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const ACCOUNT = /^acct_[A-Za-z0-9]{6,60}$/;
const SESSION = /^cs_(test|live)_[A-Za-z0-9]{1,200}$/;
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
    const now = await stripe<Account>(deps, "GET", `/v1/accounts/${account}`).catch((e) => {
      // the business disconnected and the message was lost: forget that account and make a new one
      if (e instanceof StripeError && e.code === "account_invalid") return null;
      throw e;
    });
    if (now === null) {
      await rpc(deps, "spa_pay_account_state", { p_account: account, p_charges_enabled: null });
      account = null;
    } else if (now.charges_enabled === true) {
      await rpc(deps, "spa_pay_account_state", { p_account: account, p_charges_enabled: true });
      return reply(200, { ready: true });
    }
  }
  if (!account) {
    // The business is the seller: it has Stripe's full dashboard, pays Stripe's fees and answers for its own losses.
    const made = await stripe<Account>(deps, "POST", "/v1/accounts", {
      // the ticket, not the spa: Stripe repeats an old answer for a day, so a spa that disconnected would get its old
      // account back. Two at once make two accounts, and the database keeps the first.
      idempotencyKey: `account:${body.ticket}`,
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

type Hold = {
  hold_id: string;
  stripe_account: string;
  stripe_session: string | null;
  mode: "guarantee" | "deposit" | "full";
  amount_pence: number;
  item_name: string;
  starts_at: string;
  guest_email: string;
  terms: string;
  expires_at: string;
};
type Session = { id: string; url: string | null; status: "open" | "complete" | "expired" };

const LONDON = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

async function start(body: Record<string, unknown>, deps: Ready): Promise<Response> {
  const back = backAddress(body.back);
  if (typeof body.token !== "string" || !TOKEN.test(body.token) || !back) {
    return reply(400, { error: "body" });
  }
  const [hold] = await rpc<Hold[]>(deps, "spa_pay_start_claim", { p_token: body.token });
  if (!hold) return reply(404, { error: "ended" });
  if (hold.stripe_session) {
    const open = await stripe<Session>(
      deps,
      "GET",
      `/v1/checkout/sessions/${hold.stripe_session}`,
      { account: hold.stripe_account },
    );
    if (open.status === "open" && open.url) return reply(200, { url: open.url });
    await settle(deps, hold.stripe_account, hold.stripe_session, null);
    return reply(409, { error: open.status });
  }
  // the secret part stays after the #, so our own server never logs it
  const link = `${back.href}#${body.token}`;
  const form: Record<string, string> = {
    mode: hold.mode === "guarantee" ? "setup" : "payment",
    "payment_method_types[0]": "card",
    client_reference_id: hold.hold_id,
    customer_email: hold.guest_email,
    expires_at: String(Math.floor(Date.parse(hold.expires_at) / 1000)),
    locale: "en-GB",
    success_url: `${back.href}?card=done#${body.token}`,
    cancel_url: link,
    "custom_text[submit][message]": hold.terms,
  };
  if (hold.mode === "guarantee") {
    // a saved card can only be charged later when it belongs to a customer
    form.customer_creation = "always";
  } else {
    form["line_items[0][quantity]"] = "1";
    form["line_items[0][price_data][currency]"] = "gbp";
    form["line_items[0][price_data][unit_amount]"] = String(hold.amount_pence);
    form["line_items[0][price_data][product_data][name]"] =
      `${hold.item_name}, ${LONDON.format(new Date(hold.starts_at))}`;
  }
  const page = await stripe<Session>(deps, "POST", "/v1/checkout/sessions", {
    account: hold.stripe_account,
    idempotencyKey: `start:${hold.hold_id}`,
    form,
  });
  await rpc(deps, "spa_pay_start_save", { p_hold: hold.hold_id, p_session: page.id });
  return reply(200, { url: page.url });
}

type Method = {
  id: string;
  card?: { brand: string; last4: string; exp_month: number; exp_year: number };
};
type Finished = Omit<Session, "url"> & {
  mode: "payment" | "setup";
  payment_status: string;
  amount_total: number | null;
  customer: string | null;
  payment_intent: { id: string; payment_method: Method | null } | null;
  setup_intent: { status: string; payment_method: Method | null } | null;
};

/** Asks Stripe how a page ended and gives the answer to the database, which decides what it means. */
async function settle(deps: Ready, account: string, session: string, event: string | null) {
  // messages can be late, repeated or out of order, so nothing in them is used but the page's id
  const page = await stripe<Finished>(
    deps,
    "GET",
    `/v1/checkout/sessions/${session}?expand[]=payment_intent.payment_method&expand[]=setup_intent.payment_method`,
    { account },
  );
  const setup = page.mode === "setup";
  const complete =
    page.status === "complete" &&
    (setup ? page.setup_intent?.status === "succeeded" : page.payment_status === "paid");
  if (!complete && page.status !== "expired") return;
  const method = (setup ? page.setup_intent : page.payment_intent)?.payment_method;
  const result = await rpc<string>(deps, "spa_pay_result", {
    p_event: event,
    p_account: account,
    p_session: session,
    p_type: complete ? "completed" : "expired",
    p_details: complete
      ? {
          amount_pence: setup ? 0 : page.amount_total,
          payment_intent: page.payment_intent?.id ?? null,
          customer: page.customer,
          payment_method: method?.id ?? null,
          card_brand: method?.card?.brand ?? null,
          card_last4: method?.card?.last4 ?? null,
          card_exp_month: method?.card?.exp_month ?? null,
          card_exp_year: method?.card?.exp_year ?? null,
        }
      : null,
  });
  // the refund is written down already: if it cannot be sent now, the database asks again
  if (result === "refund") await send(deps, null).catch(() => null);
}

type Waiting = {
  payment_id: string;
  kind: "fee" | "refund";
  amount_pence: number;
  stripe_account: string;
  payment_intent: string | null;
  customer: string | null;
  payment_method: string | null;
  booking_ref: string | null;
};

const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 60) : null);

function move(deps: Ready, row: Waiting) {
  const call = {
    account: row.stripe_account,
    // the row's own id: the same row can never move money twice
    idempotencyKey: `${row.kind}:${row.payment_id}`,
  };
  const amount = String(row.amount_pence);
  return row.kind === "refund"
    ? stripe<{ id: string; status: string }>(deps, "POST", "/v1/refunds", {
        ...call,
        form: { payment_intent: row.payment_intent ?? "", amount },
      })
    : stripe<{ id: string; status: string }>(deps, "POST", "/v1/payment_intents", {
        ...call,
        form: {
          amount,
          currency: "gbp",
          customer: row.customer ?? "",
          payment_method: row.payment_method ?? "",
          "payment_method_types[0]": "card",
          off_session: "true",
          confirm: "true",
          description: `Spa cancellation or no-show fee, ${row.booking_ref ?? ""}`,
        },
      });
}

/** Sends one named row, or everything that is due. One failure never stops the rest. */
async function send(deps: Ready, payment: string | null) {
  const rows = await rpc<Waiting[]>(deps, "spa_pay_run_claim", { p_payment: payment });
  for (const row of rows) {
    const save = (p_state: "paid" | "failed", p_ref: string | null, p_code: string | null) =>
      rpc(deps, "spa_pay_run_save", { p_payment: row.payment_id, p_state, p_ref, p_code });
    try {
      const done = await move(deps, row);
      // a refund is "pending" while the bank works on it; refund.failed tells us if it comes back
      const ok =
        done.status === "succeeded" || (row.kind === "refund" && done.status === "pending");
      await save(ok ? "paid" : "failed", done.id, ok ? null : done.status);
    } catch (e) {
      const code = e instanceof StripeError ? e.code || e.type : "";
      const refused =
        e instanceof StripeError &&
        [400, 402, 404].includes(e.status) &&
        // the first try may have worked: this only says that the second one looked different
        e.type !== "idempotency_error";
      deps.log({
        fn: "spa-pay",
        action: "run",
        payment: row.payment_id,
        outcome: refused ? "refused" : "will_retry",
        status: e instanceof StripeError ? e.status : undefined,
        code,
      });
      if (refused) await save("failed", null, code);
    }
  }
}

async function run(body: Record<string, unknown>, deps: Ready): Promise<Response> {
  const payment = body.payment ?? null;
  if (payment !== null && (typeof payment !== "string" || !UUID.test(payment))) {
    return reply(400, { error: "body" });
  }
  await send(deps, payment);
  if (payment === null) {
    const pages = await rpc<{ stripe_account: string; stripe_session: string }[]>(
      deps,
      "spa_pay_open_pages",
      {},
    );
    for (const p of pages) {
      await settle(deps, p.stripe_account, p.stripe_session, null).catch(() =>
        deps.log({ fn: "spa-pay", action: "run", outcome: "page_not_settled" }),
      );
    }
  }
  return reply(200, { ok: true });
}

async function check(body: Record<string, unknown>, deps: Ready): Promise<Response> {
  if (typeof body.token !== "string" || !TOKEN.test(body.token)) {
    return reply(400, { error: "body" });
  }
  const [page] = await rpc<{ stripe_account: string; stripe_session: string }[]>(
    deps,
    "spa_pay_check_claim",
    { p_token: body.token },
  );
  if (page) await settle(deps, page.stripe_account, page.stripe_session, null);
  return reply(200, { ok: true });
}

type StripeEvent = {
  id?: unknown;
  type?: unknown;
  account?: unknown;
  livemode?: unknown;
  data?: { object?: { id?: unknown; failure_reason?: unknown } };
};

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
    case "checkout.session.completed":
    case "checkout.session.expired": {
      const id = event.data?.object?.id;
      if (typeof id !== "string" || !SESSION.test(id) || typeof event.id !== "string") {
        return reply(200, { ignored: true });
      }
      await settle(deps, event.account, id, event.id);
      return reply(200, { ok: true });
    }
    case "refund.failed":
      await rpc(deps, "spa_pay_refund_failed", {
        p_account: event.account,
        p_refund: text(event.data?.object?.id),
        p_code: text(event.data?.object?.failure_reason),
      });
      return reply(200, { ok: true });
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
  const raw = await req.text();
  if (raw.length > MAX_BODY) return reply(413, { error: "size" });
  const signature = req.headers.get("stripe-signature");
  let action = "message";
  try {
    if (signature !== null) return await message(raw, signature, deps);
    let body: Record<string, unknown>;
    try {
      body = Object(JSON.parse(raw));
    } catch {
      return reply(400, { error: "body" });
    }
    action = String(body.action).slice(0, 20);
    if (action === "connect") return await connect(body, deps);
    if (action === "start") return await start(body, deps);
    if (action === "check") return await check(body, deps);
    if (action === "run") return await run(body, deps);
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
