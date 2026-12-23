import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { handle, type Deps } from "./handler";

const NOW = 1_798_000_000;
const SECRET = "whsec_for_tests";
const TICKET = "3f2b8c1e-5d4a-4b7c-9e6f-0a1b2c3d4e5f";
const LOCATION = "7a1b8c1e-5d4a-4b7c-9e6f-0a1b2c3d4e5f";
const BACK = "https://app.example.test/app/oak/spa/setup/online";

type Reply = { status?: number; body: unknown };

function setup(
  options: {
    key?: string;
    rpc?: Record<string, unknown>;
    stripe?: Record<string, Reply>;
  } = {},
) {
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    void args;
    if (!(name in (options.rpc ?? {}))) throw new Error(`unexpected rpc ${name}`);
    return { data: options.rpc![name], error: null };
  });
  const calls: { key: string; init: RequestInit; form: URLSearchParams }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const key = `${init.method} ${url.replace("https://api.stripe.com", "")}`;
    calls.push({ key, init, form: new URLSearchParams(String(init.body ?? "")) });
    const reply = options.stripe?.[key];
    if (!reply) throw new Error(`unexpected call ${key}`);
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  });
  const log = vi.fn();
  const deps: Deps = {
    stripeKey: options.key ?? "sk_test_abc",
    webhookSecret: SECRET,
    db: { rpc },
    fetch,
    now: () => NOW,
    log,
  };
  return { deps, rpc, fetch, calls, log };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://x.test/functions/v1/spa-pay", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const sign = (body: string, at = NOW, secret = SECRET) =>
  `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}`;

const connect = { action: "connect", ticket: TICKET, back: BACK };
const claimed = (stripe_account: string | null) => ({
  spa_pay_connect_claim: [
    { organisation_id: "o", location_id: LOCATION, business_name: "Oak & Co", stripe_account },
  ],
});

describe("spa-pay keys", () => {
  it.each(["sk_live_abc", "rk_test_abc", "", "xsk_test_abc"])(
    "refuses to work with the key %j, and calls nobody",
    async (key) => {
      const s = setup({ key });
      const body = JSON.stringify({ type: "account.updated" });
      for (const req of [post(connect), post(body, { "stripe-signature": sign(body) })]) {
        expect((await handle(req, s.deps)).status).toBe(500);
      }
      expect(s.fetch).not.toHaveBeenCalled();
      expect(s.rpc).not.toHaveBeenCalled();
    },
  );
});

describe("connect", () => {
  it("creates an account the business runs itself, and returns Stripe's sign-up page", async () => {
    const s = setup({
      rpc: { ...claimed(null), spa_pay_account_save: "acct_New123" },
      stripe: {
        "POST /v1/accounts": { body: { id: "acct_New123", charges_enabled: false } },
        "POST /v1/account_links": { body: { url: "https://connect.stripe.com/setup/x" } },
      },
    });
    const res = await handle(post(connect), s.deps);
    expect(await res.json()).toEqual({ url: "https://connect.stripe.com/setup/x" });
    expect(Object.fromEntries(s.calls[0].form)).toEqual({
      country: "GB",
      "business_profile[name]": "Oak & Co",
      "controller[stripe_dashboard][type]": "full",
      "controller[fees][payer]": "account",
      "controller[losses][payments]": "stripe",
      "controller[requirement_collection]": "stripe",
    });
    expect(new Headers(s.calls[0].init.headers).get("Idempotency-Key")).toBe(`account:${TICKET}`);
    expect(s.rpc).toHaveBeenCalledWith("spa_pay_account_save", {
      p_location: LOCATION,
      p_account: "acct_New123",
      p_charges_enabled: false,
    });
    expect(Object.fromEntries(s.calls[1].form)).toEqual({
      account: "acct_New123",
      type: "account_onboarding",
      return_url: `${BACK}?stripe=back`,
      refresh_url: `${BACK}?stripe=again`,
    });
  });

  it("does not start again for an account that is ready", async () => {
    const s = setup({
      rpc: { ...claimed("acct_Old123"), spa_pay_account_state: true },
      stripe: {
        "GET /v1/accounts/acct_Old123": { body: { id: "acct_Old123", charges_enabled: true } },
      },
    });
    expect(await (await handle(post(connect), s.deps)).json()).toEqual({ ready: true });
    expect(s.rpc).toHaveBeenCalledWith("spa_pay_account_state", {
      p_account: "acct_Old123",
      p_charges_enabled: true,
    });
  });

  it("starts afresh when Stripe no longer lets us into the saved account", async () => {
    const s = setup({
      rpc: {
        ...claimed("acct_Old123"),
        spa_pay_account_state: true,
        spa_pay_account_save: "acct_New123",
      },
      stripe: {
        "GET /v1/accounts/acct_Old123": {
          status: 403,
          body: { error: { type: "invalid_request_error", code: "account_invalid" } },
        },
        "POST /v1/accounts": { body: { id: "acct_New123", charges_enabled: false } },
        "POST /v1/account_links": { body: { url: "https://connect.stripe.com/setup/x" } },
      },
    });
    expect(await (await handle(post(connect), s.deps)).json()).toEqual({
      url: "https://connect.stripe.com/setup/x",
    });
    expect(s.rpc).toHaveBeenCalledWith("spa_pay_account_state", {
      p_account: "acct_Old123",
      p_charges_enabled: null,
    });
  });

  it("keeps the saved account when Stripe fails for any other reason", async () => {
    const s = setup({
      rpc: claimed("acct_Old123"),
      stripe: {
        "GET /v1/accounts/acct_Old123": { status: 500, body: { error: { type: "api_error" } } },
      },
    });
    expect((await handle(post(connect), s.deps)).status).toBe(502);
    expect(s.rpc).toHaveBeenCalledTimes(1);
  });

  it("refuses a ticket the database does not know", async () => {
    const s = setup({ rpc: { spa_pay_connect_claim: [] } });
    expect((await handle(post(connect), s.deps)).status).toBe(403);
    expect(s.fetch).not.toHaveBeenCalled();
  });

  it.each([
    { ...connect, ticket: "x" },
    { ...connect, back: "javascript:alert(1)" },
    { ...connect, back: "http://evil.example" },
    { ...connect, back: "https://user@evil.example" },
    { action: "other" },
    "not json",
  ])("refuses %j without using the ticket", async (body) => {
    const s = setup();
    expect((await handle(post(body), s.deps)).status).toBe(400);
    expect(s.rpc).not.toHaveBeenCalled();
  });

  it("answers 502 when Stripe refuses, and logs no names", async () => {
    const s = setup({
      rpc: claimed(null),
      stripe: {
        "POST /v1/accounts": {
          status: 400,
          body: { error: { type: "invalid_request_error", code: "bad", message: "Oak & Co" } },
        },
      },
    });
    expect((await handle(post(connect), s.deps)).status).toBe(502);
    expect(JSON.stringify(s.log.mock.calls)).not.toContain("Oak");
    expect(JSON.stringify(s.log.mock.calls)).toContain("invalid_request_error");
  });
});

const TOKEN = "Ab-_".repeat(10) + "abc";
const MANAGE = "https://app.example.test/book/manage";
const start = { action: "start", token: TOKEN, back: MANAGE };
const hold = {
  hold_id: "0d1b8c1e-5d4a-4b7c-9e6f-0a1b2c3d4e5f",
  stripe_account: "acct_Old123",
  stripe_session: null,
  mode: "deposit",
  amount_pence: 2000,
  item_name: "Swedish massage",
  starts_at: "2027-01-02T10:00:00+00:00",
  guest_email: "sam@example.test",
  terms: "I agree to pay £20.00",
  expires_at: "2026-12-23T12:32:00+00:00",
};
const PAGE = {
  id: "cs_test_1",
  url: "https://checkout.stripe.com/c/pay/cs_test_1",
  status: "open",
};

describe("start", () => {
  it("opens one payment page on the business's own account, for the amount in the database", async () => {
    const s = setup({
      rpc: { spa_pay_start_claim: [hold], spa_pay_start_save: null },
      stripe: { "POST /v1/checkout/sessions": { body: PAGE } },
    });
    const res = await handle(post({ ...start, amount_pence: 1 }), s.deps);
    expect(await res.json()).toEqual({ url: PAGE.url });
    const headers = new Headers(s.calls[0].init.headers);
    expect(headers.get("Stripe-Account")).toBe("acct_Old123");
    expect(headers.get("Idempotency-Key")).toBe(`start:${hold.hold_id}`);
    expect(Object.fromEntries(s.calls[0].form)).toEqual({
      mode: "payment",
      "payment_method_types[0]": "card",
      client_reference_id: hold.hold_id,
      customer_email: "sam@example.test",
      expires_at: String(Date.parse(hold.expires_at) / 1000),
      locale: "en-GB",
      success_url: `${MANAGE}?card=done#${TOKEN}`,
      cancel_url: `${MANAGE}#${TOKEN}`,
      "custom_text[submit][message]": hold.terms,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "gbp",
      "line_items[0][price_data][unit_amount]": "2000",
      "line_items[0][price_data][product_data][name]": "Swedish massage, 02/01/2027, 10:00",
    });
    expect(s.rpc).toHaveBeenCalledWith("spa_pay_start_save", {
      p_hold: hold.hold_id,
      p_session: "cs_test_1",
    });
  });

  it("saves a card, and takes nothing, for a card guarantee", async () => {
    const s = setup({
      rpc: {
        spa_pay_start_claim: [{ ...hold, mode: "guarantee", amount_pence: 0 }],
        spa_pay_start_save: null,
      },
      stripe: { "POST /v1/checkout/sessions": { body: PAGE } },
    });
    await handle(post(start), s.deps);
    const form = Object.fromEntries(s.calls[0].form);
    expect(form.mode).toBe("setup");
    expect(form.customer_creation).toBe("always");
    expect(Object.keys(form).filter((k) => k.startsWith("line_items"))).toEqual([]);
  });

  it("goes back to the page already opened for this guest", async () => {
    const s = setup({
      rpc: { spa_pay_start_claim: [{ ...hold, stripe_session: "cs_test_1" }] },
      stripe: { "GET /v1/checkout/sessions/cs_test_1": { body: PAGE } },
    });
    expect(await (await handle(post(start), s.deps)).json()).toEqual({ url: PAGE.url });
  });

  it("settles a page that is already finished instead of opening it again", async () => {
    const s = setup({
      rpc: {
        spa_pay_start_claim: [{ ...hold, stripe_session: "cs_test_1" }],
        spa_pay_result: "done",
      },
      stripe: {
        "GET /v1/checkout/sessions/cs_test_1": { body: { ...PAGE, url: null, status: "complete" } },
        [SESSION_GET]: { body: PAID },
      },
    });
    expect((await handle(post(start), s.deps)).status).toBe(409);
    expect(s.rpc.mock.calls[1][1]).toMatchObject({ p_type: "completed" });
  });

  it("knows no ended or unknown time, and asks Stripe nothing", async () => {
    const s = setup({ rpc: { spa_pay_start_claim: [] } });
    expect((await handle(post(start), s.deps)).status).toBe(404);
    expect(s.fetch).not.toHaveBeenCalled();
  });

  it.each([{ token: "short" }, { back: "http://evil.example/book/manage" }])(
    "refuses %j",
    async (change) => {
      const s = setup();
      expect((await handle(post({ ...start, ...change }), s.deps)).status).toBe(400);
    },
  );
});

const SESSION_GET =
  "GET /v1/checkout/sessions/cs_test_1?expand[]=payment_intent.payment_method&expand[]=setup_intent.payment_method";
const card = { brand: "visa", last4: "4242", exp_month: 8, exp_year: 2030, fingerprint: "secret" };
const PAID = {
  id: "cs_test_1",
  status: "complete",
  mode: "payment",
  payment_status: "paid",
  amount_total: 2000,
  customer: null,
  payment_intent: { id: "pi_1", payment_method: { id: "pm_1", card } },
  setup_intent: null,
};
const paidDetails = {
  amount_pence: 2000,
  payment_intent: "pi_1",
  customer: null,
  payment_method: "pm_1",
  card_brand: "visa",
  card_last4: "4242",
  card_exp_month: 8,
  card_exp_year: 2030,
};
const pageEvent = (type = "checkout.session.completed", id = "cs_test_1") =>
  JSON.stringify({
    id: "evt_9",
    type,
    account: "acct_Old123",
    livemode: false,
    // what the message says about money is never used
    data: { object: { id, amount_total: 1, payment_status: "paid", status: "complete" } },
  });
const send = (body: string, s: ReturnType<typeof setup>) =>
  handle(post(body, { "stripe-signature": sign(body) }), s.deps);

describe("a finished page", () => {
  it("is read again from Stripe, on that account, and given to the database", async () => {
    const s = setup({
      rpc: { spa_pay_result: "done" },
      stripe: { [SESSION_GET]: { body: PAID } },
    });
    expect((await send(pageEvent(), s)).status).toBe(200);
    expect(new Headers(s.calls[0].init.headers).get("Stripe-Account")).toBe("acct_Old123");
    expect(s.rpc).toHaveBeenCalledWith("spa_pay_result", {
      p_event: "evt_9",
      p_account: "acct_Old123",
      p_session: "cs_test_1",
      p_type: "completed",
      p_details: paidDetails,
    });
  });

  it("keeps the saved card and its customer for a guarantee", async () => {
    const s = setup({
      rpc: { spa_pay_result: "done" },
      stripe: {
        [SESSION_GET]: {
          body: {
            ...PAID,
            mode: "setup",
            payment_status: "no_payment_required",
            amount_total: null,
            customer: "cus_1",
            payment_intent: null,
            setup_intent: { status: "succeeded", payment_method: { id: "pm_1", card } },
          },
        },
      },
    });
    await send(pageEvent(), s);
    expect(s.rpc.mock.calls[0][1].p_details).toEqual({
      ...paidDetails,
      amount_pence: 0,
      payment_intent: null,
      customer: "cus_1",
    });
  });

  it("frees the time when the page has closed", async () => {
    const s = setup({
      rpc: { spa_pay_result: "done" },
      stripe: { [SESSION_GET]: { body: { ...PAID, status: "expired", payment_status: "unpaid" } } },
    });
    await send(pageEvent("checkout.session.expired"), s);
    expect(s.rpc.mock.calls[0][1]).toMatchObject({ p_type: "expired", p_details: null });
  });

  it.each([
    { status: "open", payment_status: "unpaid" },
    { status: "complete", payment_status: "unpaid" },
  ])("books nothing while Stripe says %j", async (change) => {
    const s = setup({ stripe: { [SESSION_GET]: { body: { ...PAID, ...change } } } });
    expect((await send(pageEvent(), s)).status).toBe(200);
    expect(s.rpc).not.toHaveBeenCalled();
  });

  it("asks Stripe to send the message again when the database cannot be reached", async () => {
    const s = setup({ stripe: { [SESSION_GET]: { body: PAID } } });
    s.rpc.mockResolvedValueOnce({ data: null, error: { code: "40P01" } as never });
    expect((await send(pageEvent(), s)).status).toBe(500);
  });

  it("never puts a strange page id in an address", async () => {
    const s = setup();
    expect((await send(pageEvent(undefined, "../accounts"), s)).status).toBe(200);
    expect(s.fetch).not.toHaveBeenCalled();
  });
});

describe("check", () => {
  it("settles a page whose message never came, for a guest who has come back", async () => {
    const s = setup({
      rpc: {
        spa_pay_check_claim: [{ stripe_account: "acct_Old123", stripe_session: "cs_test_1" }],
        spa_pay_result: "done",
      },
      stripe: { [SESSION_GET]: { body: PAID } },
    });
    expect(await (await handle(post({ action: "check", token: TOKEN }), s.deps)).json()).toEqual({
      ok: true,
    });
    expect(s.rpc.mock.calls[1][1]).toMatchObject({ p_event: null, p_type: "completed" });
  });

  it("asks Stripe nothing for a settled or unknown link", async () => {
    const s = setup({ rpc: { spa_pay_check_claim: [] } });
    expect((await handle(post({ action: "check", token: TOKEN }), s.deps)).status).toBe(200);
    expect((await handle(post({ action: "check", token: "x" }), s.deps)).status).toBe(400);
    expect(s.fetch).not.toHaveBeenCalled();
  });
});

const PAYMENT = "9c1b8c1e-5d4a-4b7c-9e6f-0a1b2c3d4e5f";
const refund = {
  payment_id: PAYMENT,
  kind: "refund",
  amount_pence: 1500,
  stripe_account: "acct_Old123",
  payment_intent: "pi_1",
  customer: null,
  payment_method: "pm_1",
  booking_ref: "SPA-7K3P9",
};
const fee = { ...refund, kind: "fee", payment_intent: null, customer: "cus_1" };
const run = { action: "run", payment: PAYMENT };
const money = (row: object, stripe: Record<string, Reply>) =>
  setup({ rpc: { spa_pay_run_claim: [row], spa_pay_run_save: null }, stripe });
const saved = (s: ReturnType<typeof setup>) =>
  s.rpc.mock.calls.find(([name]) => name === "spa_pay_run_save")?.[1];

describe("run", () => {
  it("sends a refund with its own id, so that sending it twice returns the money once", async () => {
    const s = money(refund, { "POST /v1/refunds": { body: { id: "re_1", status: "succeeded" } } });
    expect(await (await handle(post(run), s.deps)).json()).toEqual({ ok: true });
    const headers = new Headers(s.calls[0].init.headers);
    expect(headers.get("Idempotency-Key")).toBe(`refund:${PAYMENT}`);
    expect(headers.get("Stripe-Account")).toBe("acct_Old123");
    expect(Object.fromEntries(s.calls[0].form)).toEqual({ payment_intent: "pi_1", amount: "1500" });
    expect(saved(s)).toEqual({
      p_payment: PAYMENT,
      p_state: "paid",
      p_ref: "re_1",
      p_code: null,
    });
  });

  it("charges the saved card for a fee, for the amount in the database", async () => {
    const s = money(fee, {
      "POST /v1/payment_intents": { body: { id: "pi_2", status: "succeeded" } },
    });
    await handle(post({ ...run, amount_pence: 1 }), s.deps);
    expect(new Headers(s.calls[0].init.headers).get("Idempotency-Key")).toBe(`fee:${PAYMENT}`);
    expect(Object.fromEntries(s.calls[0].form)).toEqual({
      amount: "1500",
      currency: "gbp",
      customer: "cus_1",
      payment_method: "pm_1",
      "payment_method_types[0]": "card",
      off_session: "true",
      confirm: "true",
      description: "Spa cancellation or no-show fee, SPA-7K3P9",
    });
    expect(saved(s)).toMatchObject({ p_state: "paid", p_ref: "pi_2" });
  });

  it.each([
    [402, "card_error", "insufficient_funds"],
    [400, "invalid_request_error", "charge_already_refunded"],
  ])("records Stripe's %i as not paid, with its code only", async (status, type, code) => {
    const s = money(fee, {
      "POST /v1/payment_intents": {
        status,
        body: { error: { type, code, message: "Sam Hill's card" } },
      },
    });
    expect((await handle(post(run), s.deps)).status).toBe(200);
    expect(saved(s)).toEqual({
      p_payment: PAYMENT,
      p_state: "failed",
      p_ref: null,
      p_code: code,
    });
    expect(JSON.stringify(s.log.mock.calls)).not.toContain("Sam");
  });

  // the money may or may not have moved, or the fault is ours: the same request is sent again later
  it.each([
    [401, ""],
    [403, ""],
    [409, ""],
    [429, ""],
    [500, ""],
    [400, "idempotency_error"],
  ])("leaves the row waiting on a %i %s", async (status, type) => {
    const s = money(fee, { "POST /v1/payment_intents": { status, body: { error: { type } } } });
    expect((await handle(post(run), s.deps)).status).toBe(200);
    expect(saved(s)).toBeUndefined();
  });

  it("leaves the row waiting when Stripe cannot be reached, and goes on to the next", async () => {
    const other = { ...refund, payment_id: LOCATION };
    const s = setup({
      rpc: { spa_pay_run_claim: [fee, other], spa_pay_run_save: null, spa_pay_open_pages: [] },
      stripe: { "POST /v1/refunds": { body: { id: "re_1", status: "pending" } } },
    });
    await handle(post({ action: "run" }), s.deps);
    expect(s.rpc.mock.calls.filter(([n]) => n === "spa_pay_run_save")).toHaveLength(1);
    expect(saved(s)).toMatchObject({ p_payment: LOCATION, p_state: "paid" });
  });

  it("with no payment named, also settles pages Stripe never told us about", async () => {
    const s = setup({
      rpc: {
        spa_pay_run_claim: [],
        spa_pay_open_pages: [{ stripe_account: "acct_Old123", stripe_session: "cs_test_1" }],
        spa_pay_result: "done",
      },
      stripe: { [SESSION_GET]: { body: PAID } },
    });
    await handle(post({ action: "run" }), s.deps);
    expect(s.rpc).toHaveBeenCalledWith(
      "spa_pay_result",
      expect.objectContaining({ p_type: "completed" }),
    );
  });

  it("refuses a payment that is not an id", async () => {
    const s = setup();
    expect((await handle(post({ action: "run", payment: "x" }), s.deps)).status).toBe(400);
    expect(s.rpc).not.toHaveBeenCalled();
  });

  it("sends a refund at once when a guest paid too late, and still answers Stripe if it cannot", async () => {
    const s = setup({
      rpc: { spa_pay_result: "refund", spa_pay_run_claim: [refund], spa_pay_run_save: null },
      stripe: {
        [SESSION_GET]: { body: PAID },
        "POST /v1/refunds": { body: { id: "re_1", status: "succeeded" } },
      },
    });
    expect((await send(pageEvent(), s)).status).toBe(200);
    expect(saved(s)).toMatchObject({ p_state: "paid" });
    const broken = setup({
      rpc: { spa_pay_result: "refund" },
      stripe: { [SESSION_GET]: { body: PAID } },
    });
    expect((await send(pageEvent(), broken)).status).toBe(200);
  });

  it("hears of a refund that a bank sent back", async () => {
    const body = JSON.stringify({
      id: "evt_5",
      type: "refund.failed",
      account: "acct_Old123",
      livemode: false,
      data: { object: { id: "re_1", failure_reason: "expired_or_canceled_card" } },
    });
    const s = setup({ rpc: { spa_pay_refund_failed: null } });
    expect((await send(body, s)).status).toBe(200);
    expect(s.rpc).toHaveBeenCalledWith("spa_pay_refund_failed", {
      p_account: "acct_Old123",
      p_refund: "re_1",
      p_code: "expired_or_canceled_card",
    });
  });
});

describe("messages from Stripe", () => {
  const event = JSON.stringify({
    id: "evt_1",
    type: "account.updated",
    account: "acct_Old123",
    livemode: false,
    data: { object: { id: "acct_Old123", charges_enabled: false } },
  });

  it("asks Stripe for the account as it is now, not as the message says", async () => {
    const s = setup({
      rpc: { spa_pay_account_state: true },
      stripe: {
        "GET /v1/accounts/acct_Old123": { body: { id: "acct_Old123", charges_enabled: true } },
      },
    });
    const res = await handle(post(event, { "stripe-signature": sign(event) }), s.deps);
    expect(res.status).toBe(200);
    expect(s.rpc).toHaveBeenCalledWith("spa_pay_account_state", {
      p_account: "acct_Old123",
      p_charges_enabled: true,
    });
  });

  it("forgets an account the business has disconnected", async () => {
    const gone = event.replace("account.updated", "account.application.deauthorized");
    const s = setup({ rpc: { spa_pay_account_state: true } });
    expect((await handle(post(gone, { "stripe-signature": sign(gone) }), s.deps)).status).toBe(200);
    expect(s.rpc).toHaveBeenCalledWith("spa_pay_account_state", {
      p_account: "acct_Old123",
      p_charges_enabled: null,
    });
  });

  it("accepts either signature while a secret is being changed", async () => {
    const s = setup({ rpc: { spa_pay_account_state: true } });
    const gone = event.replace("account.updated", "account.application.deauthorized");
    const header = sign(gone, NOW, "old").replace("v1=", "v1=00,v1=") + `,${sign(gone).slice(13)}`;
    expect((await handle(post(gone, { "stripe-signature": header }), s.deps)).status).toBe(200);
  });

  it.each([
    ["a changed body", event.replace("evt_1", "evt_2"), sign(event)],
    ["another secret", event, sign(event, NOW, "whsec_other")],
    ["an old signature", event, sign(event, NOW - 301)],
    ["a signature from the future", event, sign(event, NOW + 301)],
    ["no v1", event, `t=${NOW},v0=${sign(event).split("v1=")[1]}`],
    ["rubbish", event, "rubbish"],
  ])("answers 400 to %s and touches nothing", async (_name, body, signature) => {
    const s = setup();
    expect((await handle(post(body, { "stripe-signature": signature }), s.deps)).status).toBe(400);
    expect(s.rpc).not.toHaveBeenCalled();
    expect(s.fetch).not.toHaveBeenCalled();
  });

  it("ignores live events and kinds it does not use", async () => {
    for (const body of [
      event.replace('"livemode":false', '"livemode":true'),
      event.replace("account.updated", "payout.paid"),
    ]) {
      const s = setup();
      const res = await handle(post(body, { "stripe-signature": sign(body) }), s.deps);
      expect(await res.json()).toEqual({ ignored: true });
      expect(s.rpc).not.toHaveBeenCalled();
    }
  });
});
