import { describe, expect, it } from "vitest";
import { formatUnitCost, priceFor, unitCostOf } from "./cost";

describe("unitCostOf", () => {
  it("keeps £4.00 for 1,000 g as 0.4p a gram", () => {
    expect(unitCostOf("4.00", "1,000")).toBe(0.4);
    expect(unitCostOf("£5", "750")).toBe(0.6667);
    expect(unitCostOf("1.80", "")).toBe(180);
    expect(unitCostOf("1.80", "1")).toBe(180);
  });
  it("tells nothing typed and £0 apart from a wrong amount", () => {
    expect(unitCostOf("", "1")).toBeNull();
    expect(unitCostOf("0.00", "10")).toBe(0);
    for (const [price, per] of [
      ["-1", "1"],
      ["1.234", "1"],
      ["4", "0"],
      ["4", "x"],
      ["0.01", "1000000"],
      ["200000", "1"],
    ])
      expect(unitCostOf(price!, per!)).toBeUndefined();
  });
});

describe("priceFor", () => {
  it("shows a price that gives back the same cost", () => {
    expect(priceFor(180)).toEqual({ price: "1.80", per: "1" });
    expect(priceFor(0.4)).toEqual({ price: "4.00", per: "1000" });
    expect(priceFor(0)).toEqual({ price: "0.00", per: "1" });
    // £4.55 for 12, £4.00 for 750 g, £5.00 for 750 g, £0.77 for 2
    expect(priceFor(37.9167)).toEqual({ price: "4.55", per: "12" });
    expect(priceFor(0.5333)).toEqual({ price: "4.00", per: "750" });
    expect(priceFor(0.6667)).toEqual({ price: "5.00", per: "750" });
    expect(priceFor(38.5)).toEqual({ price: "0.77", per: "2" });
    for (let n = 1; n < 4000; n++) {
      const cost = (n * 37) / 10000;
      const { price, per } = priceFor(cost);
      expect(unitCostOf(price, per)).toBe(cost);
    }
  });
});

describe("formatUnitCost", () => {
  it("never shows a small cost as £0.00", () => {
    expect(formatUnitCost(180)).toBe("£1.80");
    expect(formatUnitCost(0.4)).toBe("0.4p");
    expect(formatUnitCost(0.6667)).toBe("0.6667p");
    expect(formatUnitCost(150.25)).toBe("£1.5025");
    expect(formatUnitCost(0)).toBe("£0.00");
  });
});
