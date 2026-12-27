import { describe, expect, it } from "vitest";
import {
  besideBudget,
  capexOrRepair,
  ifApproved,
  monthlyDepreciation,
  mostOver,
  payback,
  restOfBudget,
  stepsOf,
  yearOfPurchases,
  type PurchaseRow,
} from "./purchases";

describe("payback", () => {
  it("£26,500 that brings £7,000 a year pays back in 3.8 years", () => {
    expect(payback(2650000, 700000)).toEqual({ years: 3.8, returnPct: 26.4 });
  });
  it("30% less takes 5.4 years", () => {
    expect(payback(2650000, 700000, 30)).toEqual({ years: 5.4, returnPct: 18.5 });
  });
  it("no benefit typed is not known, never 0", () => {
    expect(payback(2650000, null)).toBeNull();
    expect(payback(2650000, 0)).toBeNull();
  });
});

describe("monthlyDepreciation", () => {
  it("shares the cost over the months it lasts", () => {
    expect(monthlyDepreciation(2650000, 120)).toBe(22083);
    expect(monthlyDepreciation(2650000, null)).toBeNull();
  });
});

describe("capexOrRepair", () => {
  const no = { lasting: false, whole: false, better: false, back: false, half: false };
  it.each([
    ["a new oven with delivery and installation", { ...no, lasting: true, whole: true }, "capex"],
    ["an oven door seal", { ...no, lasting: true, back: true }, "repair"],
    ["the whole boiler", { ...no, lasting: true, whole: true, half: true }, "capex"],
    ["bedrooms repainted like for like", { ...no, lasting: true, back: true }, "repair"],
    [
      "new bathrooms and layout, with redecoration",
      { ...no, lasting: true, better: true, back: true },
      "split",
    ],
    ["20 televisions at £300, as one group", { ...no, lasting: true, whole: true }, "capex"],
    ["software paid by the month", no, "running"],
    ["training and wages before opening", no, "running"],
  ] as const)("%s", (_, answers, want) => {
    expect(capexOrRepair(answers)).toBe(want);
  });
  it("more than half of a heating system is CAPEX, even when it only puts back what was there", () => {
    expect(capexOrRepair({ ...no, lasting: true, back: true, half: true })).toBe("capex");
  });
  it("says nothing when nothing fits", () => {
    expect(capexOrRepair({ ...no, lasting: true })).toBeNull();
  });
});

const row = (p: Partial<PurchaseRow>): PurchaseRow => ({
  id: "1",
  stage: "approved",
  cost_pence: 100,
  budget_pence: null,
  more_pence: null,
  billed_pence: 0,
  expected_pence: 100,
  paid_pence: 0,
  earlier: false,
  ...p,
});

describe("yearOfPurchases", () => {
  it("counts what is agreed, keeps requests apart and leaves older years out", () => {
    const y = yearOfPurchases(
      [
        row({ id: "beds", stage: "in_use", expected_pence: 1045000, paid_pence: 1045000 }),
        row({ id: "oven", stage: "ordered", expected_pence: 1450000, paid_pence: 300000 }),
        row({ id: "spa", stage: "ordered", expected_pence: 2650000, paid_pence: 800000 }),
        row({ id: "seats", stage: "asked", cost_pence: 620000, expected_pence: 620000 }),
        row({ id: "idea", stage: "draft", cost_pence: 5, expected_pence: 5 }),
        row({ id: "old", stage: "ordered", expected_pence: 9999, paid_pence: 9999, earlier: true }),
      ],
      5130000,
    );
    expect(y).toMatchObject({
      budget: 5130000,
      agreed: 5145000,
      paid: 2145000,
      over: 15000,
      waiting: 620000,
      waitingCount: 1,
      agreedCount: 3,
    });
  });
  it("keeps money that was spent on a purchase that was cancelled", () => {
    const y = yearOfPurchases(
      [
        row({
          stage: "cancelled",
          billed_pence: 200000,
          cost_pence: 1000000,
          expected_pence: 200000,
          paid_pence: 200000,
        }),
      ],
      null,
    );
    expect(y).toMatchObject({ agreed: 200000, paid: 200000, over: null, budget: null });
  });
  it("says that what is paid is not known, never £0", () => {
    expect(yearOfPurchases([row({ paid_pence: null })], 100).paid).toBeNull();
  });
  it("counts what waits from an earlier year, which is decided now", () => {
    const y = yearOfPurchases(
      [
        row({ stage: "asked", cost_pence: 620000, earlier: true }),
        row({ stage: "in_use", more_pence: 5000, earlier: true }),
      ],
      100,
    );
    expect(y).toMatchObject({ waiting: 625000, waitingCount: 2, agreed: 0 });
  });
  it("counts more money that is asked for as waiting", () => {
    const y = yearOfPurchases([row({ more_pence: 50 })], 100);
    expect(y).toMatchObject({ waiting: 50, waitingCount: 1, agreed: 100 });
  });
});

describe("ifApproved", () => {
  it("says what is left of the budget after this one, and what else waits", () => {
    const rows = [
      row({ id: "a", expected_pence: 5000 }),
      row({ id: "b", stage: "asked", cost_pence: 3000 }),
      row({ id: "c", stage: "asked", cost_pence: 1000 }),
    ];
    expect(ifApproved(rows, 10000, "b", 3000)).toEqual({
      budget: 10000,
      agreed: 5000,
      others: 1000,
      left: 2000,
    });
  });
  it("without a budget, nothing is left over to say", () => {
    expect(ifApproved([], null, "b", 3000)).toEqual({
      budget: null,
      agreed: 0,
      others: 0,
      left: null,
    });
  });
});

describe("stepsOf", () => {
  it("shows the five steps and where it is", () => {
    expect(stepsOf("ordered").map((s) => `${s.key}:${s.state}`)).toEqual([
      "asked:done",
      "approved:done",
      "ordered:now",
      "in_use:next",
      "closed:next",
    ]);
  });
  it("a draft has not started, and a refused one stops at the decision", () => {
    expect(stepsOf("draft").every((s) => s.state === "next")).toBe(true);
    expect(stepsOf("refused")).toEqual([
      { key: "asked", state: "done" },
      { key: "refused", state: "now" },
    ]);
  });
});

describe("purchases beside the budget", () => {
  const row = (o: Partial<PurchaseRow>): PurchaseRow => ({
    id: "a",
    stage: "ordered",
    cost_pence: 0,
    budget_pence: null,
    more_pence: null,
    billed_pence: 0,
    expected_pence: 0,
    paid_pence: 0,
    earlier: false,
    ...o,
  });
  it("one over the budget, one under, and one that was not in it", () => {
    expect(besideBudget(row({ budget_pence: 14_000_00, expected_pence: 14_500_00 }))).toBe(500_00);
    expect(besideBudget(row({ budget_pence: 24_000_00, expected_pence: 23_650_00 }))).toBe(-350_00);
    expect(besideBudget(row({ expected_pence: 900_00 }))).toBeNull();
  });
  it("the total agrees: what no agreed purchase has used of the budget is the rest of it", () => {
    const rows = [
      row({ budget_pence: 14_000_00, expected_pence: 14_500_00 }),
      row({ id: "b", stage: "asked", budget_pence: 5_000_00, expected_pence: 5_000_00 }),
      row({ id: "c", earlier: true, budget_pence: 9_00, expected_pence: 9_00 }),
    ];
    expect(restOfBudget(rows, 20_000_00)).toBe(6_000_00);
    expect(restOfBudget(rows, null)).toBeNull();
  });
  it("leaves out a cancelled purchase that cost nothing, as the list does", () => {
    const rows = [
      row({ stage: "approved", budget_pence: 26_500_00 }),
      row({ stage: "cancelled", budget_pence: 14_000_00, expected_pence: 0 }),
    ];
    expect(restOfBudget(rows, 51_300_00)).toBe(24_800_00);
  });
  it("names the purchase that is most over, also one that was not in the budget", () => {
    const oven = row({ id: "oven", budget_pence: 14_000_00, expected_pence: 14_500_00 });
    const van = row({ id: "van", expected_pence: 2_000_00 });
    expect(mostOver([oven])?.id).toBe("oven");
    expect(mostOver([oven, van])?.id).toBe("van");
    expect(mostOver([row({ stage: "asked", expected_pence: 9 })])).toBeNull();
  });
});
