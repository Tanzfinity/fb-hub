import { describe, expect, it } from "vitest";
import { failureWord, paymentView, type SpaPayment } from "./payments";

const row = (change: Partial<SpaPayment>): SpaPayment => ({
  id: "1",
  kind: "guarantee",
  amount_pence: 0,
  state: "saved",
  reason: null,
  failure_code: null,
  terms_text: "I agree",
  terms_amount_pence: 4000,
  agreed_at: null,
  released_at: null,
  card_brand: "visa",
  card_last4: "4242",
  card_exp_month: 8,
  card_exp_year: 2030,
  created_at: "2026-12-23T10:00:00Z",
  ...change,
});
const fee = (change: Partial<SpaPayment> = {}) =>
  row({ id: "2", kind: "fee", amount_pence: 3000, state: "paid", ...change });
const refund = (amount_pence: number, state: SpaPayment["state"] = "paid") =>
  row({ id: "3", kind: "refund", amount_pence, state });

describe("a fee", () => {
  it("can be charged only after a no-show or a late cancellation", () => {
    expect(paymentView([row({})], "confirmed").feePence).toBe(0);
    expect(paymentView([row({})], "completed").feePence).toBe(0);
    expect(paymentView([row({})], "no_show").feePence).toBe(4000);
    expect(paymentView([row({})], "cancelled").feePence).toBe(4000);
    expect(paymentView([row({ released_at: "x" })], "cancelled").feePence).toBe(0);
  });
  it("is charged once, unless the card was refused", () => {
    expect(paymentView([row({}), fee({ state: "waiting" })], "no_show").feePence).toBe(0);
    const refused = fee({ state: "failed", failure_code: "card_declined" });
    expect(paymentView([row({}), refused], "no_show").feePence).toBe(4000);
    const unknown = fee({ state: "failed", failure_code: "not_confirmed" });
    expect(paymentView([row({}), unknown], "no_show").feePence).toBe(0);
  });
  it("needs a card that has not been erased", () => {
    expect(paymentView([row({ card_last4: null })], "no_show").feePence).toBe(0);
  });
});

describe("a no-show", () => {
  it("has no fee before the visit has started", () => {
    expect(paymentView([row({})], "no_show", false).feePence).toBe(0);
    expect(paymentView([row({})], "cancelled", false).feePence).toBe(4000);
  });
});

describe("a refund", () => {
  const deposit = row({ kind: "deposit", amount_pence: 2000, state: "paid" });
  it("is never more than what is left of what was paid", () => {
    expect(paymentView([deposit], "confirmed").refundPence).toBe(2000);
    expect(paymentView([deposit, refund(500), refund(100, "waiting")], "x").refundPence).toBe(1400);
    expect(paymentView([deposit, refund(2000, "failed")], "x").refundPence).toBe(2000);
    // it may have reached the guest, so it is not offered again
    const unknown = { ...refund(800, "failed"), failure_code: "not_confirmed" };
    expect(paymentView([deposit, unknown], "x").refundPence).toBe(1200);
    expect(paymentView([deposit], "no_show").feePence).toBe(0);
  });
  it("can give back a fee, and nothing for a card that was only saved", () => {
    expect(paymentView([row({}), fee()], "no_show").refundPence).toBe(3000);
    expect(paymentView([row({})], "no_show").refundPence).toBe(0);
    expect(paymentView([], "confirmed")).toMatchObject({ agreed: null, refundPence: 0 });
  });
});

it("puts Stripe's reasons into plain words", () => {
  expect(failureWord("insufficient_funds")).toBe("funds");
  expect(failureWord("do_not_honor")).toBe("declined");
  expect(failureWord("not_confirmed")).toBe("notConfirmed");
  expect(failureWord("something_new")).toBe("other");
  expect(failureWord(null)).toBe("other");
});
