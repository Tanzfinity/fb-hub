import { describe, expect, it } from "vitest";
import { costingProblem, costingSchema, priceSchema } from "./costing-schemas";

const RECIPE = "6f1c1d4e-1111-4a3b-9c1d-111111111111";
const ITEM = "6f1c1d4e-2222-4a3b-9c1d-222222222222";
const SUB = "6f1c1d4e-3333-4a3b-9c1d-333333333333";
const SITE = "6f1c1d4e-4444-4a3b-9c1d-444444444444";

const line = { itemId: ITEM, quantity: "180", unit: "g", note: "Patty" };
const costing = (lines: unknown[], extra: Record<string, string> = {}) => ({
  recipeId: RECIPE,
  yieldPortions: "1",
  targetGp: "70",
  lines: JSON.stringify(lines),
  ...extra,
});

describe("costingSchema", () => {
  it("accepts stock item and sub-recipe lines", () => {
    const r = costingSchema.safeParse(
      costing([line, { subRecipeId: SUB, quantity: "2", unit: "portion" }]),
    );
    expect(r.success).toBe(true);
    expect(r.data?.lines).toEqual([
      { item_id: ITEM, quantity: 180, unit: "g", note: "Patty" },
      { sub_recipe_id: SUB, quantity: 2, unit: "portion", note: null },
    ]);
    expect(r.data?.targetGp).toBe(70);
  });

  it("refuses more than 60 lines", () => {
    expect(costingSchema.safeParse(costing(Array(61).fill(line))).success).toBe(false);
    expect(costingSchema.safeParse(costing(Array(60).fill(line))).success).toBe(true);
  });

  it("accepts amounts to 3 decimal places and refuses a fourth", () => {
    for (const q of ["1.005", "0.035", "12.345"])
      expect(costingSchema.safeParse(costing([{ ...line, quantity: q }])).success).toBe(true);
    expect(costingSchema.safeParse(costing([{ ...line, quantity: "1.0005" }])).success).toBe(false);
  });

  it("refuses a quantity of 0 or over 100000", () => {
    expect(costingSchema.safeParse(costing([{ ...line, quantity: "0" }])).success).toBe(false);
    expect(costingSchema.safeParse(costing([{ ...line, quantity: "100001" }])).success).toBe(false);
  });

  it("refuses a target outside 1–95% and portions outside 1–1000", () => {
    expect(costingSchema.safeParse(costing([line], { targetGp: "96" })).success).toBe(false);
    expect(costingSchema.safeParse(costing([line], { targetGp: "0" })).success).toBe(false);
    expect(costingSchema.safeParse(costing([line], { yieldPortions: "1001" })).success).toBe(false);
  });

  it("counts sub-recipes in portions only, and refuses lines that are not JSON", () => {
    expect(
      costingSchema.safeParse(costing([{ subRecipeId: SUB, quantity: "1", unit: "g" }])).success,
    ).toBe(false);
    expect(costingSchema.safeParse({ ...costing([]), lines: "not json" }).success).toBe(false);
  });
});

describe("priceSchema", () => {
  const price = (p: string, vat = "20") => ({
    recipeId: RECIPE,
    locationId: SITE,
    price: p,
    vatRate: vat,
  });

  it("turns pounds into pence", () => {
    expect(priceSchema.safeParse(price("12.50")).data?.pricePence).toBe(1250);
    expect(priceSchema.safeParse(price("£9")).data?.pricePence).toBe(900);
  });

  it("treats an empty price as removing it", () => {
    const r = priceSchema.safeParse(price(""));
    expect(r.success).toBe(true);
    expect(r.data?.pricePence).toBeNull();
  });

  it("refuses VAT other than 0, 5 or 20% and prices that are not money", () => {
    expect(priceSchema.safeParse(price("12", "7")).success).toBe(false);
    expect(priceSchema.safeParse(price("12", "5")).success).toBe(true);
    expect(priceSchema.safeParse(price("abc")).success).toBe(false);
    expect(priceSchema.safeParse(price("12.505")).success).toBe(false);
  });
});

describe("what is wrong with a costing, in words", () => {
  const why = (extra: Record<string, string>, l = [line]) => {
    const r = costingSchema.safeParse(costing(l, extra));
    return r.success ? null : costingProblem(r.error);
  };
  it("names the box to correct", () => {
    expect(why({}, [{ ...line, quantity: "abc" }])).toBe("quantity");
    expect(why({ yieldPortions: "abc" })).toBe("yield");
    expect(why({ targetGp: "abc" })).toBe("target");
    expect(why({ recipeId: "x" })).toBe("invalid");
  });
  it("and the price", () => {
    const r = priceSchema.safeParse({
      recipeId: RECIPE,
      locationId: SITE,
      price: "abc",
      vatRate: "20",
    });
    expect(r.success ? null : costingProblem(r.error)).toBe("price");
  });
});
