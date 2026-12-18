import { describe, expect, it } from "vitest";
import { costingRows, type CostingReportRow } from "./costing-rows";

const labels = {
  incomplete: "No price at this site",
  noPrice: "Price not set",
  below: "Below target",
  ok: "On target",
};

const row = (o: Partial<CostingReportRow>): CostingReportRow => ({
  location_id: "l1",
  name: "Burger",
  is_sub_recipe: false,
  complete: true,
  cost_pence: 312.4,
  price_pence: 1450,
  gp_pct: 74.1,
  target_gp_pct: 70,
  below_target: false,
  ...o,
});

describe("costingRows", () => {
  it("formats money and percentages for a dish on target", () => {
    expect(costingRows([row({})], labels)).toEqual([
      {
        locationId: "l1",
        cells: ["Burger", "£3.12", "£14.50", "74.1%", "70.0%", "On target"],
        bad: undefined,
      },
    ]);
  });

  it("flags a dish below target in red on GP and status", () => {
    const [r] = costingRows([row({ gp_pct: 61.25, below_target: true })], labels);
    expect(r!.cells[3]).toBe("61.3%");
    expect(r!.cells[5]).toBe("Below target");
    expect(r!.bad).toEqual([3, 5]);
  });

  it("flags an incomplete dish as having no price at this site", () => {
    const [r] = costingRows([row({ complete: false, cost_pence: null, gp_pct: null })], labels);
    expect(r!.cells).toEqual(["Burger", "–", "£14.50", "–", "70.0%", "No price at this site"]);
    expect(r!.bad).toEqual([1, 5]);
  });

  it("leaves out sub-recipes and keeps dishes without a price unflagged", () => {
    const rows = costingRows(
      [row({ is_sub_recipe: true, name: "Sauce" }), row({ price_pence: null, gp_pct: null })],
      labels,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.cells[2]).toBe("–");
    expect(rows[0]!.cells[5]).toBe("Price not set");
    expect(rows[0]!.bad).toBeUndefined();
  });
});
