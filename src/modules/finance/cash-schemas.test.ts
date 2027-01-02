import { describe, expect, it } from "vitest";
import {
  accountSchema,
  balancesSchema,
  cashSettingsSchema,
  parseBalance,
  planSchema,
} from "./cash-schemas";

const CO = "6f2d8d0e-5b0c-4a53-9d5e-0d6c1a2b3c4d";
const ACC = "7f2d8d0e-5b0c-4a53-9d5e-0d6c1a2b3c4d";
const problem = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? null : r.error!.issues[0].message;
const set = (v: Record<string, unknown>) => cashSettingsSchema.safeParse({ company: CO, ...v });

describe("balances", () => {
  it("reads an amount below £0, and never takes an empty box for £0", () => {
    expect(["84,000", "-250", "−£1,200.50", "£-3", "0", "-0"].map(parseBalance)).toEqual([
      8_400_000, -25_000, -120_050, -300, 0, 0,
    ]);
    expect(["", "  ", "-", "12,50", "--5", "abc", null].map(parseBalance)).toEqual(
      Array(7).fill(null),
    );
  });
  it("needs a day, whether the day is in it, and an amount in every box", () => {
    const one = { company: CO, day: "2026-12-24", hasDay: "yes", [`balance_${ACC}`]: "-5" };
    expect(balancesSchema.parse(one)).toEqual({
      company: CO,
      day: "2026-12-24",
      hasDay: true,
      items: [{ account_id: ACC, amount_pence: -500 }],
    });
    expect(problem(balancesSchema.safeParse({ ...one, [`balance_${ACC}`]: "" }))).toBe("balance");
    expect(problem(balancesSchema.safeParse({ ...one, day: "24/12/2026" }))).toBe("balanceDay");
    expect(problem(balancesSchema.safeParse({ ...one, hasDay: "" }))).toBe("balanceHasDay");
    expect(
      problem(balancesSchema.safeParse({ company: CO, day: "2026-12-24", hasDay: "no" })),
    ).toBe("balance");
  });
  it("an account that is read from Xero can be left empty, one that is typed can't", () => {
    const READ = ACC.replace("7", "8");
    const two = {
      company: CO,
      day: "2026-12-24",
      hasDay: "yes",
      [`balance_${ACC}`]: "5",
      [`balance_${READ}`]: " ",
      [`read_${READ}`]: "1",
    };
    expect(balancesSchema.parse(two).items).toEqual([{ account_id: ACC, amount_pence: 500 }]);
    expect(balancesSchema.parse({ ...two, [`balance_${READ}`]: "7" }).items).toHaveLength(2);
    expect(problem(balancesSchema.safeParse({ ...two, [`balance_${ACC}`]: "" }))).toBe("balance");
    expect(problem(balancesSchema.safeParse({ ...two, [`balance_${READ}`]: "x" }))).toBe("balance");
  });
  it("an account has a name, never its number", () => {
    expect(accountSchema.parse({ company: CO, name: " Main ", overdraft: "" })).toMatchObject({
      name: "Main",
      overdraft: 0,
      id: null,
      closed: false,
    });
    expect(problem(accountSchema.safeParse({ company: CO, name: "Main 20-45-12 1234 5678" }))).toBe(
      "accountNumber",
    );
    expect(accountSchema.safeParse({ company: CO, name: "Reserve 2026, tier 45" }).success).toBe(
      true,
    );
    expect(problem(accountSchema.safeParse({ company: CO, name: "12345678" }))).toBe(
      "accountNumber",
    );
    expect(problem(accountSchema.safeParse({ company: CO, name: "Main", overdraft: "-5" }))).toBe(
      "overdraft",
    );
  });
});

describe("cashSettingsSchema", () => {
  it("sends only the answers of its own question, and an empty choice takes them back", () => {
    expect(set({ part: "sales", from: "" }).data?.p).toEqual({ sales_from: null });
    expect(set({ part: "pay", every: "", payDay: "28" }).data?.p).toEqual({
      pay_every: null,
      pay_day: null,
      pay_start: null,
    });
    expect(set({ part: "lowest", lowest: "60,000" }).data?.p).toEqual({ lowest_pence: 6_000_000 });
    expect(set({ part: "lowest", lowest: "" }).data?.p).toEqual({ lowest_pence: null });
  });
  it("a pay day belongs to its rhythm", () => {
    expect(
      set({ part: "pay", every: "month", payDay: "31", payStart: "2027-01-08" }).data?.p,
    ).toEqual({ pay_every: "month", pay_day: 31, pay_start: null });
    expect(problem(set({ part: "pay", every: "month", payDay: "" }))).toBe("cashPayDay");
    expect(problem(set({ part: "pay", every: "week", payDay: "5" }))).toBe("cashPayStart");
  });
  it("quarters need their months, monthly returns and other schemes don't", () => {
    expect(problem(set({ part: "vat", scheme: "standard", every: "3" }))).toBe("vatQuarter");
    expect(
      set({ part: "vat", scheme: "cash", every: "1", quarter: "2", paidBy: "transfer" }).data?.p,
    ).toEqual({ vat_scheme: "cash", vat_every: 1, vat_quarter: null, vat_paid_by: "transfer" });
    expect(
      set({ part: "vat", scheme: "none", every: "3", quarter: "2", paidBy: "transfer" }).data?.p,
    ).toEqual({ vat_scheme: "none", vat_every: 3, vat_quarter: null, vat_paid_by: null });
  });
  it("every VAT rate is typed, and 0% is a rate", () => {
    const rates = {
      rate_sales_rooms: "20",
      rate_sales_food_drink: "17.5%",
      rate_sales_events: "0",
      rate_sales_spa: "20",
      rate_sales_other: "20",
    };
    expect(set({ part: "rates", ...rates }).data?.p).toEqual({
      sales_vat_bp: {
        sales_rooms: 2000,
        sales_food_drink: 1750,
        sales_events: 0,
        sales_spa: 2000,
        sales_other: 2000,
      },
    });
    expect(problem(set({ part: "rates", ...rates, rate_sales_spa: "" }))).toBe("percent");
  });
  it("tips have a day", () => {
    expect(problem(set({ part: "tips", owed: "500" }))).toBe("tipsDay");
    expect(set({ part: "tips", owed: "", on: "2027-01-01" }).data?.p).toEqual({
      tips_owed_pence: null,
      tips_on: "2027-01-01",
    });
  });
});

describe("planSchema", () => {
  const loan = {
    company: CO,
    name: "Bank loan",
    kind: "loan",
    amount: "2,500",
    firstOn: "2027-01-05",
  };
  it("a loan always goes out and new money always comes in", () => {
    expect(planSchema.parse({ ...loan, way: "in", repeats: "month" }).p).toMatchObject({
      money_in: false,
      amount_pence: 250_000,
      repeats: "month",
      last_on: null,
    });
    expect(planSchema.parse({ ...loan, kind: "new_money", way: "out" }).p.money_in).toBe(true);
    expect(problem(planSchema.safeParse({ ...loan, kind: "other" }))).toBe("planWay");
  });
  it("a VAT return is for a period and comes once", () => {
    const vat = { ...loan, kind: "vat_return", way: "out", repeats: "month" };
    expect(problem(planSchema.safeParse(vat))).toBe("vatPeriod");
    expect(planSchema.parse({ ...vat, vatPeriod: "2026-12-01" }).p).toMatchObject({
      repeats: "once",
      vat_period: "2026-12-01",
    });
    expect(planSchema.parse({ ...loan, vatPeriod: "2026-12-01" }).p.vat_period).toBeNull();
  });
  it("the last day is not before the first, and a single payment has none", () => {
    expect(problem(planSchema.safeParse({ ...loan, repeats: "month", lastOn: "2027-01-04" }))).toBe(
      "planLast",
    );
    expect(
      planSchema.parse({ ...loan, repeats: "once", lastOn: "2028-01-01" }).p.last_on,
    ).toBeNull();
  });
});
