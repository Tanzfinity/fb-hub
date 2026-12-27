import { describe, expect, it } from "vitest";
import { ownedSections, purchaseSections } from "./capex-file";
import type { Say } from "./pl-words";
import type { OwnedItem, PurchaseItem } from "./purchase-load";

const t = ((key: string) => key) as unknown as Say;
const nameOf = (id: string | null) => (id === null ? "The business" : `Property ${id}`);

const purchase = (p: Partial<PurchaseItem>) =>
  ({
    id: "1",
    name: "Beds",
    location_id: "a",
    kind: "growth",
    stage: "ordered",
    planned_month: "2027-02-01",
    budget_pence: 10_000,
    expected_pence: 12_000,
    paid_pence: 3_000,
    earlier: false,
    ...p,
  }) as PurchaseItem;
const item = (p: Partial<OwnedItem>) =>
  ({
    id: "1",
    name: "Oven",
    location_id: null,
    in_use_from: "2026-01-05",
    life_months: 120,
    months_left: 60,
    cost_pence: 1_000,
    end_value_pence: 100,
    month_pence: 8,
    value_pence: 500,
    gone_on: null,
    gone_reason: null,
    sold_pence: null,
    result_pence: null,
    ...p,
  }) as OwnedItem;

describe("purchaseSections", () => {
  it("marks what is over its budget, and says when there is no budget or no payments", () => {
    const [s] = purchaseSections(
      t,
      [purchase({}), purchase({ budget_pence: null, paid_pence: null })],
      [],
      nameOf,
    );
    expect(s.problems).toEqual([[7], []]);
    expect(s.rows[0].slice(5, 7)).toEqual([10_000, 12_000]);
    expect(s.rows[1][5]).toBe("capex.list.notInBudget");
    expect(s.rows[1][8]).toBe("capex.figures.paidNone");
  });
  it("lists what is in the budget and not asked for only when there is some", () => {
    expect(purchaseSections(t, [], [], nameOf)).toHaveLength(1);
  });
});

describe("ownedSections", () => {
  it("adds up only what the business still has", () => {
    const [have, gone] = ownedSections(
      t,
      [
        item({}),
        item({ id: "2", cost_pence: 2_000 }),
        item({ gone_on: "2026-05-01", gone_reason: "sold", sold_pence: 40, result_pence: -60 }),
      ],
      nameOf,
      (d) => `day ${d}`,
    );
    expect(have.total?.slice(4, 8)).toEqual([3_000, 200, 16, 1_000]);
    expect(gone.rows).toEqual([
      ["Oven", "The business", "capex.items.goneWords.sold", "day 2026-05-01", 1_000, 40, -60],
    ]);
  });
});
