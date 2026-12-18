import { describe, expect, it } from "vitest";
import { costStatus, dishLoadError, formatPct, gpPct, netPence, unitsFor } from "./costing";
import { formatPence } from "@/core/money";

// Must agree with supabase/tests/recipe_costing_test.sql (R7, R8).
describe("recipe costing figures", () => {
  it("takes VAT out of the price", () => {
    expect(netPence(1200, 20)).toBe(1000);
    expect(netPence(1200, 0)).toBe(1200);
    expect(netPence(1050, 5)).toBe(1000);
  });

  it("works out GP % to one decimal place", () => {
    expect(gpPct(220, 1200, 20)).toBe(78);
    expect(gpPct(220, 1200, 0)).toBe(81.7);
    expect(gpPct(0, 500, 20)).toBe(100);
  });

  it("does not divide by zero", () => {
    const tiny = gpPct(10, 1, 20);
    expect(tiny).not.toBeNull();
    expect(Number.isFinite(tiny)).toBe(true);
    expect(tiny as number).toBeLessThan(0);
    expect(gpPct(100, 0, 20)).toBeNull();
  });

  it("offers the units that convert to the stock item's unit", () => {
    expect(unitsFor("kg")).toEqual(["g", "kg"]);
    expect(unitsFor("g")).toEqual(["g", "kg"]);
    expect(unitsFor("litre")).toEqual(["ml", "litre"]);
    expect(unitsFor("bottle")).toEqual(["bottle"]);
  });

  it("gives each dish one status", () => {
    expect(costStatus({ complete: false, price_pence: 1200, below_target: false })).toBe(
      "incomplete",
    );
    expect(costStatus({ complete: true, price_pence: null, below_target: false })).toBe("noPrice");
    expect(costStatus({ complete: true, price_pence: 1200, below_target: true })).toBe("below");
    expect(costStatus({ complete: true, price_pence: 1200, below_target: false })).toBe("ok");
  });

  it("formats money and percentages", () => {
    expect(formatPence(220)).toBe("£2.20");
    expect(formatPct(78)).toBe("78.0%");
    expect(formatPct(-12.34)).toBe("-12.3%");
  });
});

describe("recipe costing wording", () => {
  const strings = (node: unknown): string[] =>
    typeof node === "string"
      ? [node]
      : node && typeof node === "object"
        ? Object.values(node).flatMap(strings)
        : [];

  it("never claims safety or compliance and says the figures are expected, not sales", async () => {
    const messages = (await import("@/messages/en-GB.json")).default as {
      stock: { costing: unknown };
      help: { guides: Record<string, unknown> };
    };
    const all = [
      ...strings(messages.stock.costing),
      ...strings(messages.help.guides["cost-a-dish"]),
    ];
    expect(all.length).toBeGreaterThan(20);
    for (const s of all) expect(s).not.toMatch(/\b(safe|free from|compliant|guarantee)/i);
    expect(messages.stock.costing).toMatchObject({
      footer: "Expected figures from current stock prices, not from sales.",
    });
    expect(messages.help.guides["cost-a-dish"]).toBeDefined();
  });
});

describe("loading a dish's costing", () => {
  const timeout = { code: "57014" };
  it("does not count the priced lines refusal for a dish not costed yet", () => {
    expect(
      dishLoadError({ costed: false, errors: [null, null], pricedError: { code: "22023" } }),
    ).toBeNull();
  });
  it("still reports a priced lines error once the dish is costed", () => {
    expect(dishLoadError({ costed: true, errors: [null], pricedError: { code: "22023" } })).toEqual(
      { code: "22023" },
    );
  });
  it("reports the first other error whether costed or not", () => {
    expect(dishLoadError({ costed: false, errors: [null, timeout], pricedError: null })).toBe(
      timeout,
    );
  });
});
