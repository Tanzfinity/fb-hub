import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { CASH_PARTS, missingForAnswer, type CashMove } from "./cash-flow";
import type { CashFlow } from "./cash-setup";
import {
  cashStory,
  GAP_STEP,
  gapHref,
  gapLink,
  gapWords,
  heldNotes,
  moveHref,
  moveMeta,
  moveName,
  notHeld,
  scenarios,
  weeksOf,
} from "./cash-words";
import type { Say } from "./pl-words";

const t = createTranslator({ locale: "en-GB", messages, namespace: "finance" }) as unknown as Say;

const move = (over: Partial<CashMove>): CashMove => ({
  on_day: "2027-02-03",
  due_on: "2027-02-03",
  part: "vat",
  what: null,
  pence: -100,
  vat_pence: 0,
  sure: "known",
  source_kind: "plan",
  source_id: "p",
  item_key: null,
  state: "ahead",
  event_day: null,
  ...over,
});
/** The drawing that was approved: £66,000 at the lowest, £4,000 of guests, £60,000 to keep. */
const flow = (over: Partial<CashFlow> = {}): CashFlow => ({
  company_id: "c",
  companies: [{ id: "c", name: "Fernhill" }],
  settings: {
    lowest_pence: 6_000_000,
    card_days: 2,
    supplier_days: 30,
    pay_every: "month",
    pay_day: 28,
    pay_start: null,
    hmrc_share_bp: 2000,
    hmrc_every: "month",
    hmrc_paid_by: null,
    vat_scheme: "standard",
    vat_every: 3,
    vat_quarter: 3,
    vat_paid_by: null,
    sales_vat_bp: {},
    sales_from: "budget",
    tips_owed_pence: null,
    tips_on: null,
  },
  accounts: [],
  balance: { on_day: "2026-12-24", pence: 8_400_000, has_day: true, overdraft: 0 },
  plans: [],
  to_sort: [],
  today: "2026-12-28",
  balance_from: null,
  tips_use: null,
  tips_note: { company_pence: 0, missing: 0 },
  vouchers_unpriced: { count: 0, pence: 0 },
  moves: [move({ pence: -1_800_000 })],
  gaps: [],
  deposits: [{ event_day: "2027-06-01", pence: 400_000 }],
  vouchers: 0,
  asked: [],
  late: [],
  last: null,
  ...over,
});
const story = (f: CashFlow) => cashStory(t, f, weeksOf(f));
const spend = (f: CashFlow) => story(f).figures.find((x) => x.key === "spend")!;

describe("cashStory", () => {
  it("says what can still be spent, and the sum behind it", () => {
    const s = story(flow());
    expect(s.answer).toBe("You can spend £2,000 more and stay above your minimum every day.");
    expect(s.why).toBe("The lowest day is 03/02/2027, when VAT is due.");
    expect(s.figures.map((f) => f.value)).toEqual(["£84,000", "£66,000", "£4,000", "£2,000"]);
    expect(spend(flow()).note).toBe("£66,000 less £4,000 less £60,000");
  });
  it("never rounds up what can be spent, nor down what is short", () => {
    const at = (lowest_pence: number) =>
      story(flow({ settings: { ...flow().settings, lowest_pence } }));
    expect(at(5_999_901).answer).toContain("£2,000 more");
    expect(at(6_199_950).answer).toBe("There is nothing to spare above your minimum.");
    expect(at(6_250_001).answer).toBe(
      "Cash may go up to £501 below your minimum. It is first below it in the week of 01/02/2027.",
    );
  });
  it("goes by the lowest day, not by the end of its week", () => {
    const f = flow({
      moves: [
        move({ on_day: "2027-02-02", pence: -3_000_000 }),
        move({ on_day: "2027-02-04", pence: 1_200_000, source_kind: "sales", part: "sales_rooms" }),
      ],
    });
    expect(story(f).answer).toBe(
      "Cash may go up to £10,000 below your minimum. It is first below it in the week of 01/02/2027.",
    );
    expect(story(f).why).toBe("The lowest day is 02/02/2027, when VAT is due.");
    expect(story(f).figures[1]).toMatchObject({ value: "£54,000", note: "On 02/02/2027" });
  });
  it("without a minimum, it says how to get one and gives no amount", () => {
    const f = flow({ settings: { ...flow().settings, lowest_pence: null } });
    expect(story(f).answer).toBe("The lowest day is 03/02/2027, with £66,000 in the bank.");
    expect(spend(f)).toMatchObject({ value: "Not known", note: "No minimum is set" });
  });
  it("without the wages or the VAT, nobody is told what they can spend", () => {
    const f = flow({
      gaps: [
        { gap: "vat", detail: null, n: 1 },
        { gap: "wages", detail: "2027-01-01", n: 2 },
        { gap: "payments", detail: null, n: 1 },
      ],
    });
    expect(story(f).answer).toBe("This forecast is not complete yet. Missing: wages, VAT.");
    expect(spend(f)).toMatchObject({ value: "Not known", note: "Missing: wages, VAT" });
  });
});

describe("scenarios", () => {
  it("gives the lowest week of each, and says from when it is below the minimum", () => {
    const f = flow({
      asked: [{ id: "a", name: "Outdoor seating", day: "2027-01-01", pence: 620_000 }],
      moves: [
        move({ pence: -1_800_000 }),
        move({
          source_kind: "sales",
          part: "sales_rooms",
          what: "sales_rooms",
          sure: "budget",
          on_day: "2027-03-01",
          pence: 1_000_000,
        }),
        move({
          source_kind: "purchase",
          part: "purchases",
          what: "Oven",
          source_id: "o",
          sure: "expected",
          pence: -100_000,
        }),
      ],
    });
    const got = scenarios(t, f);
    expect(got.map((s) => s.title)).toEqual([
      "Sales are 5% lower",
      "Sales are 10% lower",
      "Sales are 20% lower",
      "Costs are 5% higher",
      "Buy: Outdoor seating",
      "Leave out: Oven",
    ]);
    expect(got.find((s) => s.key === "buy-a")).toEqual({
      key: "buy-a",
      title: "Buy: Outdoor seating",
      words: "£6,200 with VAT, not approved yet. Below your minimum from 01/02/2027",
      result: "£58,800 at the lowest",
      bad: true,
    });
    expect(got.at(-1)).toMatchObject({ result: "£66,000 at the lowest", bad: false });
  });
});

describe("the words and the record of each amount", () => {
  const o = { base: "/app/x/finance", payments: true, events: true };
  it("names it", () => {
    expect(moveName(t, move({ source_kind: "vat", what: "2026-12-01" }))).toBe(
      "VAT to the end of December 2026",
    );
    expect(moveName(t, move({ source_kind: "budget", what: "rent", part: "overheads" }))).toBe(
      messages.finance.lines.rent,
    );
    expect(moveMeta(t, move({ due_on: "2027-01-28", state: "ask" }))).toBe(
      "Planned payment. Was due 28/01/2027, counted this week",
    );
  });
  it("a payment of an event in cash and an event without its invoice have words", () => {
    expect(gapWords(t, { gap: "not_invoiced", detail: null, n: 2 })).toBe(
      "2 events took place and are not fully invoiced yet. What they still owe is not counted.",
    );
  });
  it("leads to it, where the person can open it", () => {
    expect(moveHref(move({ source_kind: "bill", source_id: "b" }), o)).toBe(
      "/app/x/finance/costs/b",
    );
    expect(moveHref(move({ source_kind: "bill" }), { ...o, payments: false })).toBeNull();
    expect(moveHref(move({ source_kind: "delivery", source_id: "d" }), o)).toBe(
      "/app/x/finance/costs?new=1&delivery=d",
    );
    expect(moveName(t, move({ source_kind: "delivery", what: "stock_food" }))).toBe(
      moveName(t, move({ source_kind: "budget", what: "stock_food" })),
    );
    expect(moveHref(move({ source_kind: "event", source_id: "e" }), o)).toBe("/app/x/events/e");
    expect(moveHref(move({ source_kind: "event" }), { ...o, events: false })).toBeNull();
    expect(moveHref(move({ source_kind: "wages" }), o)).toBeNull();
  });
  it("every part and every kind of source has words", () => {
    for (const part of CASH_PARTS) {
      expect(messages.finance.cash.parts).toHaveProperty(part);
      expect(messages.finance.cash.goes).toHaveProperty(part);
    }
    expect(gapWords(t, { gap: "balance_old", detail: "2026-12-10", n: 18 })).toBe(
      "Your balance is of 10/12/2026, 18 days ago. A new one makes the forecast better.",
    );
    expect(gapWords(t, { gap: "vat_back", detail: "2026-12-01", n: 120_000 })).toContain("£1,200");
  });
});

describe("what is read from Xero", () => {
  it("the balance says where it is from, and a typed one doesn't", () => {
    const bank = (f: CashFlow) => story(f).figures.find((x) => x.key === "bank")!.note;
    expect(bank(flow({ balance_from: "xero" }))).toBe("Balance in Xero at the end of 24/12/2026");
    expect(bank(flow())).toBe("Typed in for 24/12/2026");
  });
  it("bills and payments have words and lead nowhere: they are in Xero", () => {
    for (const source_kind of ["link_bill", "link_payment"] as const) {
      const m = move({ source_kind, what: "Practice Butcher" });
      expect(moveName(t, m)).toBe("Practice Butcher");
      expect(moveMeta(t, m)).toContain("Xero");
      expect(moveHref(m, { base: "/app/x/finance", payments: true, events: true })).toBeNull();
    }
  });
  it("everything that is missing has its words, its day and a place to go", () => {
    for (const gap of [
      "link_not_read",
      "link_old",
      "link_no_balance",
      "link_unmatched",
      "link_skipped",
      "link_credits",
      "link_typed",
      "link_twice",
      "link_back",
      "link_accounts",
      "link_beside",
      "link_orders",
      "link_deliveries",
      "link_monthly",
    ]) {
      const words = gapWords(t, {
        gap,
        detail: gap === "link_no_balance" ? "Savings" : null,
        n: 2,
      });
      expect(words).not.toContain("cash.gaps");
      expect(words).not.toContain("£");
    }
    expect(gapWords(t, { gap: "link_old", detail: "2026-12-10", n: 3 })).toContain("10/12/2026");
    expect(gapWords(t, { gap: "link_typed", detail: "2026-12-10", n: 3 })).toContain("10/12/2026");
    expect(gapWords(t, { gap: "link_accounts", detail: "Petty cash", n: 1 })).toContain(
      "Petty cash",
    );
    expect(gapHref("link_accounts", "/f", true)).toBe("/f/setup/accounts");
    expect([gapHref("link_beside", "/f", true), GAP_STEP.link_beside]).toEqual([null, "balance"]);
    expect(gapHref("link_orders", "/f", false)).toBe("/f/capex");
    const open = (gap: string) => gapLink(gapHref(gap, "/f", true));
    expect(["link_orders", "link_old", "link_back", "budget", "pay_day"].map(open)).toEqual([
      "purchases",
      "accounts",
      "costs",
      "budget",
      "answer",
    ]);
    for (const gap of ["link_orders", "pay_day"])
      expect(messages.finance.cash.missing).toHaveProperty(open(gap));
    expect(gapHref("link_deliveries", "/f", true)).toBeNull();
    expect(gapHref("link_monthly", "/f", false)).toBe("/f/costs");
    expect(gapHref("link_old", "/f", true)).toBe("/f/setup/accounts");
    expect(gapHref("link_old", "/f", false)).toBeNull();
    expect(gapHref("link_credits", "/f", true)).toBeNull();
    expect(gapHref("link_typed", "/f", false)).toBe("/f/costs");
    expect(gapHref("link_twice", "/f", false)).toBe("/f/costs");
    expect(gapHref("budget", "/f", false)).toBe("/f/budgets");
    expect(gapHref("pay_day", "/f", true)).toBeNull();
  });
});

describe("the money held for others in the cash flow", () => {
  const off = (...gaps: string[]) =>
    flow({ gaps: gaps.map((gap) => ({ gap, detail: null, n: 1 })) });
  it("says that it isn't complete while Events or Spa is off, and gives nothing to spend", () => {
    const s = story(off("spa_off"));
    expect(s.answer).toBe("This forecast is not complete yet. Missing: spa vouchers.");
    expect(spend(off("spa_off"))).toMatchObject({ value: messages.finance.cash.figures.unknown });
    expect(spend(off("spa_off")).note).toContain("spa vouchers");
    expect(s.figures.find((f) => f.key === "guests")!.note).toBe(
      "Without spa vouchers: not connected",
    );
    expect(story(off("events_off", "spa_off")).answer).toBe(
      "This forecast is not complete yet. Missing: deposits for events, spa vouchers.",
    );
    expect(gapWords(t, { gap: "events_off", detail: null, n: 1 })).toBe(
      "Not connected, so not known: deposits for events. Events is off, and there is money held in it.",
    );
    expect(notHeld(t, off("events_off", "spa_off"))).toBe(
      "Without deposits for events, spa vouchers: not connected",
    );
    expect(notHeld(t, flow())).toBeNull();
  });
  it("says that vouchers for every property are held back in each company, to the penny", () => {
    expect(gapWords(t, { gap: "vouchers_everywhere", detail: null, n: 5_050 })).toBe(
      "Which company holds spa vouchers that are good at every property. £50.50 is held back in the cash flow of each company.",
    );
    // it is held back, so what is left to spend is still an answer
    expect(missingForAnswer([{ gap: "vouchers_everywhere", detail: null, n: 5_050 }])).toEqual([]);
  });
  it("says what of it is an estimate, and when it isn't complete", () => {
    expect(heldNotes(t, flow())).toEqual([]);
    expect(
      heldNotes(
        t,
        flow({
          vouchers_unpriced: { count: 20, pence: 200_000 },
          tips_use: "some",
          tips_note: { company_pence: 23_000, missing: 1 },
        }),
      ),
    ).toEqual([
      "20 spa vouchers have no recorded price. The value left, £2,000, is held back for guests: an estimate.",
      "£230 of the tips is the amount typed for the whole company. It counts for the properties that haven’t written down their own.",
      "1 property hasn’t written down its tips, so the money held for others may be too low.",
    ]);
  });
});
