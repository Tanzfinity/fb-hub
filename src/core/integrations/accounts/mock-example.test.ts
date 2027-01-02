import { describe, expect, it } from "vitest";
import { createMockXero, EXAMPLE_ORG, type PracticeBooks } from "./mock-xero.ts";
import { netProfit } from "./provider.ts";
import { NO_KEYS } from "./session.ts";

// The books of an example business come from the database (public.fin_link_practice_books): made with it by private.demo_finance_xero.
const BOOKS: PracticeBooks = {
  name: "Oakmere (practice Xero)",
  split: {
    id: "property",
    name: "Property",
    options: [
      { id: "h", name: "House" },
      { id: "b", name: "Brasserie" },
    ],
  },
  accounts: [
    { id: "food", name: "Food purchases", tax: "ZERORATEDINPUT" },
    { id: "linen", name: "Linen hire", tax: "INPUT2" },
  ],
  months: {
    "2026-11": [
      { id: "sales", name: "Sales", section: "income", option: "h", pence: "100000" },
      { id: "sales", name: "Sales", section: "income", option: "b", pence: "40000" },
      { id: "food", name: "Food purchases", section: "cost_of_sales", option: "b", pence: "15000" },
      { id: "acc", name: "Accountancy", section: "expenses", option: null, pence: "5000" },
    ],
  },
  bank: [{ id: "bank", name: "Main account", pence: "58500000" }],
  bills: [
    {
      id: "typed",
      supplier: "Wine Co",
      number: "WB-1",
      bill_date: "2026-11-30",
      due_date: null,
      total: "12000",
      vat: "2000",
      accounts: ["food"],
    },
  ],
};
const mock = createMockXero(
  "/p",
  async () => [],
  async () => BOOKS,
);

describe("the practice Xero of an example business", () => {
  it("has its own name, split and months, in pounds", async () => {
    expect(await mock.organisation(NO_KEYS, EXAMPLE_ORG)).toEqual({
      id: EXAMPLE_ORG,
      name: BOOKS.name,
      currency: "GBP",
      lockedTo: null,
    });
    expect(await mock.splits(NO_KEYS, EXAMPLE_ORG, true)).toEqual([BOOKS.split]);
    const split = await mock.profitAndLoss(NO_KEYS, EXAMPLE_ORG, "2026-11", BOOKS.split);
    const whole = await mock.profitAndLoss(NO_KEYS, EXAMPLE_ORG, "2026-11");
    expect(split).toHaveLength(4);
    expect(whole.map((r) => [r.id, r.option, r.pence])).toEqual([
      ["sales", null, BigInt(140_000)],
      ["food", null, BigInt(15_000)],
      ["acc", null, BigInt(5_000)],
    ]);
    expect([netProfit(split), netProfit(whole)]).toEqual([BigInt(120_000), BigInt(120_000)]);
    // a month that is not in its books: nothing, and never the café's amounts
    expect(await mock.profitAndLoss(NO_KEYS, EXAMPLE_ORG, "2026-10", BOOKS.split)).toEqual([]);
  });
  it("has its own bank, accounts and bills", async () => {
    expect(await mock.bankBalances(NO_KEYS, EXAMPLE_ORG, "2026-12-01")).toEqual([
      { id: "bank", name: "Main account", pence: BigInt(58_500_000) },
    ]);
    const facts = await mock.sendFacts(NO_KEYS, EXAMPLE_ORG);
    expect(facts.accounts.map((a) => [a.id, a.tax, a.active])).toEqual([
      ["food", "ZERORATEDINPUT", true],
      ["linen", "INPUT2", true],
    ]);
    expect(facts.rates.length).toBeGreaterThan(0);
    const q = { credit: false, number: "WB-1", billDate: "2026-11-30" };
    expect((await mock.near(NO_KEYS, EXAMPLE_ORG, q)).map((b) => b.id)).toEqual(["typed"]);
    expect(await mock.near(NO_KEYS, EXAMPLE_ORG, { ...q, credit: true })).toEqual([]);
    expect((await mock.one(NO_KEYS, EXAMPLE_ORG, { id: "typed", credit: false }))?.total).toBe(
      BigInt(12_000),
    );
  });
  it("is not what anybody else is given", async () => {
    const others = await mock.organisations(NO_KEYS);
    expect(others.map((o) => o.id)).not.toContain(EXAMPLE_ORG);
    const rows = await mock.profitAndLoss(NO_KEYS, others[0].id, "2026-11");
    expect(rows.map((r) => r.id)).not.toContain("acc");
    const q = { credit: false, number: "WB-1", billDate: "2026-11-30" };
    expect((await mock.near(NO_KEYS, others[0].id, q)).map((b) => b.id)).not.toContain("typed");
  });
  it("without books there is no such organisation", async () => {
    const bare = createMockXero("/p");
    expect(await bare.organisation(NO_KEYS, EXAMPLE_ORG)).toBeNull();
    expect(await bare.splits(NO_KEYS, EXAMPLE_ORG)).toEqual([]);
  });
});
