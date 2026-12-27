import { describe, expect, it } from "vitest";
import { accountsCheck, lifeInWords, ownedTotals } from "./assets";

const item = (value: number, over: Partial<Parameters<typeof ownedTotals>[0][number]> = {}) => ({
  cost_pence: 1_200_000,
  value_pence: value,
  month_pence: 11_250,
  gone_on: null as string | null,
  ...over,
});

describe("ownedTotals", () => {
  it("adds what is still here, and leaves out what has gone", () => {
    expect(ownedTotals([item(930_000), item(100_000), item(0, { gone_on: "2026-08-03" })])).toEqual(
      { count: 2, cost: 2_400_000, value: 1_030_000, month: 22_500 },
    );
    expect(ownedTotals([])).toEqual({ count: 0, cost: 0, value: 0, month: 0 });
  });
});

describe("accountsCheck", () => {
  const typed = { opening: 50_000_000, closing: 50_500_000, depreciation: 9_000_000, gone: 0 };
  it("closing less opening, with depreciation and what went, is what was bought", () => {
    expect(accountsCheck({ ...typed, purchases: 9_500_000 })).toEqual({
      bought: 9_500_000,
      difference: 0,
    });
    // Sold at £9,300 in the books: it left the closing value, so it is added back.
    expect(accountsCheck({ ...typed, gone: 930_000, purchases: 9_500_000 })).toEqual({
      bought: 10_430_000,
      difference: -930_000,
    });
  });
  it("says nothing until the four amounts are entered", () => {
    expect(accountsCheck({ ...typed, closing: null, purchases: 1 })).toBeNull();
  });
});

describe("lifeInWords", () => {
  it.each([
    [96, { years: 8, months: 0 }],
    [30, { years: 2, months: 6 }],
    [5, { years: 0, months: 5 }],
    [0, { years: 0, months: 0 }],
  ])("%i months", (months, words) => expect(lifeInWords(months)).toEqual(words));
});
