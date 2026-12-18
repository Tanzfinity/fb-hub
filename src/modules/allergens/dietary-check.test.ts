import { describe, expect, it } from "vitest";
import type { CheckDish } from "./check";
import { dietaryCheck } from "./dietary-check";

const dish = (
  id: string,
  allergens: CheckDish["approved"] extends infer A ? A : never,
): CheckDish => ({
  id,
  name: id,
  category: null,
  needsReview: false,
  approved: allergens,
});
const approved = (keys: { key: string; status: "contains" | "may_contain" }[]) => ({
  versionNo: 1,
  approvedAt: "2026-12-12T10:00:00Z",
  approvedByName: "Sam Patel",
  allergens: keys.map((k) => ({ ...k, kinds: [], sources: [] })) as never,
  components: [],
});

const dishes = [
  dish("Pie", approved([{ key: "gluten", status: "contains" }])),
  dish("Salad", approved([])),
  dish("Cake", approved([{ key: "milk", status: "contains" }])),
];
const menu = new Set(["Pie", "Salad"]);

describe("dietaryCheck", () => {
  it("checks each dietary line's allergens against the menu's dishes only", () => {
    const out = dietaryCheck(
      [{ guest_label: "Table 4", guests: 2, requirement: "Coeliac", allergens: ["gluten"] }],
      dishes,
      menu,
    );
    expect(out).toHaveLength(1);
    expect(out[0].allergens).toEqual(["gluten"]);
    expect(out[0].result!.contains.map((c) => c.dish.id)).toEqual(["Pie"]);
    expect(out[0].result!.noneRecorded.map((d) => d.id)).toEqual(["Salad"]);
  });

  it("gives no result for a line without a known allergen (the kitchen must judge it)", () => {
    const out = dietaryCheck(
      [
        { guest_label: "Mr Lee", guests: 1, requirement: "Vegetarian", allergens: [] },
        { guest_label: "X", guests: 1, requirement: "Odd", allergens: ["not-an-allergen"] },
      ],
      dishes,
      menu,
    );
    expect(out.map((l) => l.result)).toEqual([null, null]);
    expect(out[1].allergens).toEqual([]);
  });

  it("keeps the lines in their order and the menu's dishes do not leak in from other menus", () => {
    const out = dietaryCheck(
      [
        { guest_label: "A", guests: 1, requirement: "Milk allergy", allergens: ["milk"] },
        { guest_label: "B", guests: 3, requirement: "Coeliac", allergens: ["gluten"] },
      ],
      dishes,
      menu,
    );
    expect(out.map((l) => l.line.guest_label)).toEqual(["A", "B"]);
    expect(out[0].result!.contains).toEqual([]);
  });
});
