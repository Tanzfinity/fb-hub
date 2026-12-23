// A pretend Stripe for the local app. LOCAL TEST ONLY: no address outside this machine is called
// and no money exists. It answers the calls supabase/functions/_shared/spa-pay makes, and keeps
// accounts, pages, payments and refunds in memory until the server stops.
//
// A program (pay-check.mjs) plays the person through POST /__local/stripe:
//   {"do":"account"}                                  the business finishes Stripe's sign-up
//   {"do":"pay","session":"cs_…","card":"4242"}       the guest gives a card
//   {"do":"expire","session":"cs_…"}                  the page runs out
//   {"do":"tell","session":"cs_…"}                    Stripe sends its message about the page
//   {"do":"refund_failed","refund":"re_…"}            a bank sends a refund back
//   {"do":"state"}                                    everything, for checks
import crypto from "node:crypto";
import { handle } from "../../supabase/functions/_shared/spa-pay/handler.ts";

const WEBHOOK_SECRET = "whsec_local_stand_in_only";
/** Cards by their last four digits, as Stripe's own test cards behave. */
const CARDS = {
  4242: { brand: "visa" },
  9995: { brand: "visa", later: "insufficient_funds" },
  3184: { brand: "visa", later: "authentication_required" },
};
const id = (prefix) => `${prefix}_${crypto.randomBytes(9).toString("hex")}`;

export function stripeStandIn({ rpc, log }) {
  const state = { accounts: {}, sessions: {}, intents: {}, refunds: {}, methods: {} };
  const answered = new Map();

  const problem = (status, type, code) => ({ status, json: { error: { type, code } } });
  function answer(method, url, form, account) {
    const [, resource, one] = /^\/v1\/(.+?)(?:\/([a-z]+_\w+))?$/.exec(url.pathname) ?? [];
    const owned = (thing) => thing && thing.account === account;
    switch (`${method} ${resource}`) {
      case "POST accounts": {
        const made = {
          id: `acct_${crypto.randomBytes(8).toString("hex")}`,
          charges_enabled: false,
        };
        return { json: (state.accounts[made.id] = made) };
      }
      case "GET accounts":
        return state.accounts[one]
          ? { json: state.accounts[one] }
          : problem(404, "invalid_request_error", "account_invalid");
      case "POST account_links":
        return { json: { url: `https://connect.stripe.com/setup/${form.account}` } };
      case "POST checkout/sessions": {
        const lasts = Number(form.expires_at) - Date.now() / 1000;
        if (!state.accounts[account]?.charges_enabled || lasts < 1800 || lasts > 86400)
          return problem(400, "invalid_request_error", "parameter_invalid");
        const key = id("cs_test").replace("cs_test_", "cs_test_a1");
        return {
          json: (state.sessions[key] = {
            id: key,
            account,
            url: `https://checkout.stripe.com/c/pay/${key}`,
            status: "open",
            mode: form.mode,
            payment_status: "unpaid",
            amount_total:
              form.mode === "payment"
                ? Number(form["line_items[0][price_data][unit_amount]"])
                : null,
            customer: null,
            payment_intent: null,
            setup_intent: null,
            asked: form,
          }),
        };
      }
      case "GET checkout/sessions":
        return owned(state.sessions[one])
          ? { json: state.sessions[one] }
          : problem(404, "invalid_request_error", "resource_missing");
      case "POST payment_intents": {
        const saved = state.methods[form.payment_method];
        if (!owned(saved) || saved.customer !== form.customer)
          return problem(400, "invalid_request_error", "resource_missing");
        if (saved.later) return problem(402, "card_error", saved.later);
        const made = { id: id("pi"), account, status: "succeeded", amount: Number(form.amount) };
        return { json: (state.intents[made.id] = made) };
      }
      case "POST refunds": {
        const paid = state.intents[form.payment_intent];
        if (!owned(paid)) return problem(404, "invalid_request_error", "resource_missing");
        const back = Object.values(state.refunds).reduce(
          (n, r) => n + (r.payment_intent === paid.id ? r.amount : 0),
          0,
        );
        if (back + Number(form.amount) > paid.amount)
          return problem(400, "invalid_request_error", "charge_already_refunded");
        const made = {
          id: id("re"),
          account,
          status: "succeeded",
          payment_intent: paid.id,
          amount: Number(form.amount),
        };
        return { json: (state.refunds[made.id] = made) };
      }
      default:
        throw new Error(`stripe stand-in: ${method} ${url.pathname} is not supported`);
    }
  }

  async function pretendFetch(input, init = {}) {
    const url = new URL(String(input));
    if (url.origin !== "https://api.stripe.com") throw new Error("stripe stand-in: wrong address");
    const headers = new Headers(init.headers);
    const key = headers.get("Idempotency-Key");
    const sent = String(init.body ?? "");
    if (key && answered.has(key)) {
      const before = answered.get(key);
      if (before.sent !== sent)
        return Response.json({ error: { type: "idempotency_error" } }, { status: 400 });
      return Response.json(before.json, { status: before.status });
    }
    const form = Object.fromEntries(new URLSearchParams(sent));
    const { status = 200, json } = answer(
      init.method ?? "GET",
      url,
      form,
      headers.get("Stripe-Account"),
    );
    const kept = structuredClone(json);
    if (key) answered.set(key, { sent, status, json: kept });
    return Response.json(kept, { status });
  }

  const deps = {
    stripeKey: "sk_test_localStandInOnlyNotARealKey",
    webhookSecret: WEBHOOK_SECRET,
    db: { rpc },
    fetch: pretendFetch,
    now: () => Math.floor(Date.now() / 1000),
    log,
  };
  const call = (body, headers = {}) =>
    handle(
      new Request("http://local/functions/v1/spa-pay", { method: "POST", headers, body }),
      deps,
    );

  function tell(type, account, object) {
    const body = JSON.stringify({
      id: id("evt"),
      type,
      account,
      livemode: false,
      data: { object },
    });
    const t = deps.now();
    const signature = crypto
      .createHmac("sha256", WEBHOOK_SECRET)
      .update(`${t}.${body}`)
      .digest("hex");
    return call(body, { "Stripe-Signature": `t=${t},v1=${signature}` });
  }

  async function act({ do: what, session, card = "4242", refund }) {
    const page = state.sessions[session];
    if (what === "state") return state;
    if (what === "account") {
      for (const a of Object.values(state.accounts)) {
        a.charges_enabled = true;
        await tell("account.updated", a.id, { id: a.id });
      }
      return { ok: true };
    }
    if (what === "refund_failed") {
      const r = state.refunds[refund];
      const { status } = await tell("refund.failed", r.account, {
        id: refund,
        failure_reason: "expired_or_canceled_card",
      });
      return { status };
    }
    if (!page) throw new Error("no such page");
    if (what === "tell") {
      const type = page.status === "complete" ? "completed" : "expired";
      return {
        status: (await tell(`checkout.session.${type}`, page.account, { id: session })).status,
      };
    }
    if (page.status !== "open") throw new Error(`the page is ${page.status}`);
    if (what === "expire") page.status = "expired";
    if (what === "pay") {
      const method = {
        id: id("pm"),
        card: { brand: CARDS[card].brand, last4: String(card), exp_month: 8, exp_year: 2030 },
      };
      page.status = "complete";
      if (page.mode === "setup") {
        page.customer = id("cus");
        state.methods[method.id] = {
          account: page.account,
          customer: page.customer,
          later: CARDS[card].later,
        };
        page.setup_intent = { status: "succeeded", payment_method: method };
      } else {
        const paid = {
          id: id("pi"),
          account: page.account,
          status: "succeeded",
          amount: page.amount_total,
        };
        state.intents[paid.id] = paid;
        page.payment_status = "paid";
        page.payment_intent = { ...paid, payment_method: method };
      }
    }
    return { back: page.asked[what === "pay" ? "success_url" : "cancel_url"] };
  }
  return { call, act };
}
