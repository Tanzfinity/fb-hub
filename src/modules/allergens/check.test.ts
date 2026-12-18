import { describe, expect, it } from "vitest";
import { allergyCheck, parseSelected, type CheckDish } from "./check";
import type { ApprovedAllergen, ApprovedComponent } from "./format";

const approved = (
  allergens: ApprovedAllergen[],
  components: ApprovedComponent[] = [],
): CheckDish["approved"] => ({
  versionNo: 2,
  approvedAt: "2026-12-12T10:00:00Z",
  approvedByName: "Sam Patel",
  allergens,
  components,
});

const dish = (id: string, a: CheckDish["approved"], needsReview = false): CheckDish => ({
  id,
  name: id,
  category: null,
  needsReview,
  approved: a,
});

describe("allergyCheck", () => {
  it("returns null when no allergen is ticked", () => {
    expect(allergyCheck([dish("Soup", approved([]))], [])).toBeNull();
  });

  it("puts a dish that contains a ticked allergen in Contains, with the parts it comes from", () => {
    const r = allergyCheck(
      [
        dish(
          "Pie",
          approved(
            [{ key: "milk", status: "contains", kinds: [], sources: ["Butter"] }],
            [
              { label: "Pastry", contains: [{ key: "milk", kinds: [] }], may_contain: [] },
              { label: "Filling", contains: [], may_contain: [] },
            ],
          ),
        ),
      ],
      ["milk"],
    )!;
    expect(r.contains.map((d) => d.dish.id)).toEqual(["Pie"]);
    expect(r.contains[0].hits).toEqual([
      { key: "milk", status: "contains", kinds: [], parts: ["Pastry"], sources: ["Butter"] },
    ]);
    expect(r.mayContain).toEqual([]);
    expect(r.noneRecorded).toEqual([]);
  });

  it("puts a may-contain dish in May contain with the recorded reason", () => {
    const r = allergyCheck(
      [
        dish(
          "Bread",
          approved([{ key: "sesame", status: "may_contain", kinds: [], sources: ["Bakery mix"] }]),
        ),
      ],
      ["sesame"],
    )!;
    expect(r.mayContain[0].hits[0]).toMatchObject({ key: "sesame", sources: ["Bakery mix"] });
    expect(r.contains).toEqual([]);
  });

  it("puts a dish in Contains when it contains one ticked allergen and may contain another", () => {
    const r = allergyCheck(
      [
        dish(
          "Cake",
          approved([
            { key: "eggs", status: "contains", kinds: [], sources: [] },
            { key: "tree_nuts", status: "may_contain", kinds: ["almond"], sources: [] },
          ]),
        ),
      ],
      ["eggs", "tree_nuts"],
    )!;
    expect(r.contains).toHaveLength(1);
    expect(r.contains[0].hits.map((h) => `${h.key}:${h.status}`)).toEqual([
      "eggs:contains",
      "tree_nuts:may_contain",
    ]);
    expect(r.mayContain).toEqual([]);
  });

  it("lists each dish part once", () => {
    const line = {
      label: "Eggs",
      contains: [{ key: "eggs" as const, kinds: [] }],
      may_contain: [],
    };
    const r = allergyCheck(
      [
        dish(
          "Scramble",
          approved([{ key: "eggs", status: "contains", kinds: [], sources: [] }], [line, line]),
        ),
      ],
      ["eggs"],
    )!;
    expect(r.contains[0].hits[0].parts).toEqual(["Eggs"]);
  });

  it("ignores allergens that were not ticked", () => {
    const r = allergyCheck(
      [dish("Salad", approved([{ key: "mustard", status: "contains", kinds: [], sources: [] }]))],
      ["milk"],
    )!;
    expect(r.noneRecorded.map((d) => d.id)).toEqual(["Salad"]);
    expect(r.contains).toEqual([]);
  });

  it("never treats a dish under review or never approved as having none recorded", () => {
    const r = allergyCheck(
      [
        dish("Old", approved([]), true),
        dish("New", null),
        dish("Fish", approved([{ key: "fish", status: "contains", kinds: [], sources: [] }]), true),
      ],
      ["milk", "fish"],
    )!;
    expect(r.notConfirmed.map((d) => d.id)).toEqual(["Old", "New", "Fish"]);
    expect(r.noneRecorded).toEqual([]);
    expect(r.contains).toEqual([]);
  });
});

describe("allergyCheck with a menu", () => {
  it("checks only the dishes on the chosen menu", () => {
    const r = allergyCheck(
      [dish("Pie", approved([])), dish("Soup", approved([])), dish("Draft", null)],
      ["milk"],
      new Set(["Soup", "Draft"]),
    )!;
    expect(r.noneRecorded.map((d) => d.id)).toEqual(["Soup"]);
    expect(r.notConfirmed.map((d) => d.id)).toEqual(["Draft"]);
  });
});

describe("parseSelected", () => {
  it("keeps known allergen keys once, in the FSA order", () => {
    expect(parseSelected(["sesame", "milk", "bogus", "milk"])).toEqual(["milk", "sesame"]);
    expect(parseSelected("gluten")).toEqual(["gluten"]);
    expect(parseSelected(undefined)).toEqual([]);
  });
});
