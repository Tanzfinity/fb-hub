import { describe, expect, it } from "vitest";
import { hubPlan, lowStock, type HubGates } from "./plan";

const ALL: HubGates = {
  checks: true,
  foodSafety: true,
  incidents: true,
  handovers: true,
  shifts: true,
  covers: true,
  events: true,
  stock: true,
  stockManage: true,
  allergens: true,
};
const NONE: HubGates = Object.fromEntries(Object.keys(ALL).map((k) => [k, false])) as HubGates;

describe("hubPlan", () => {
  it("gives the Restaurant its actions, figures and cards in board order", () => {
    const p = hubPlan("restaurant", ALL);
    expect(p.actions).toEqual(["startChecks", "logIssue", "handover"]);
    expect(p.kpis).toEqual(["covers", "bookings", "team", "checks", "issues"]);
    expect(p.cards).toEqual(["checks", "allergens", "issues", "team", "events"]);
  });

  it("gives the Kitchen temperatures, deliveries, cleaning, recipes, stock and HACCP", () => {
    const p = hubPlan("kitchen", ALL);
    expect(p.actions).toEqual(["recordTemperature", "recordDelivery"]);
    expect(p.kpis).toEqual(["temperatures", "deliveries", "cleaning", "stock"]);
    expect(p.cards).toEqual([
      "temperatures",
      "deliveries",
      "cleaning",
      "recipes",
      "team",
      "stock",
      "haccp",
    ]);
  });

  it("gives Bar & drinks stock, deliveries, set-up checks, drinks allergens and events", () => {
    const p = hubPlan("bar", ALL);
    expect(p.actions).toEqual(["startBarSetUp", "recordWaste", "recordDelivery"]);
    expect(p.kpis).toEqual(["stock", "deliveries", "checks", "till"]);
    expect(p.cards).toEqual(["stock", "deliveries", "checks", "allergens", "team", "events"]);
  });

  it("never offers a card, figure or button whose module or permission is missing", () => {
    for (const kind of ["restaurant", "kitchen", "bar"] as const) {
      const p = hubPlan(kind, NONE);
      expect(p.actions, kind).toEqual([]);
      expect(p.cards, kind).toEqual([]);
      // Only the honest "Not connected" figures stay (bookings, till sales).
      expect(
        p.kpis.every((k) => k === "bookings" || k === "till"),
        kind,
      ).toBe(true);
    }
  });

  it("offers waste and stock deliveries only to stock managers", () => {
    const p = hubPlan("bar", { ...NONE, stock: true });
    expect(p.actions).toEqual([]);
    expect(p.cards).toEqual(["stock"]);
    expect(hubPlan("bar", { ...NONE, stock: true, stockManage: true }).actions).toEqual([
      "recordWaste",
      "recordDelivery",
    ]);
  });

  it("says whether the page has anything to show at all", () => {
    expect(hubPlan("kitchen", NONE).empty).toBe(true);
    expect(hubPlan("kitchen", { ...NONE, allergens: true }).empty).toBe(false);
  });
});

describe("lowStock", () => {
  it("keeps items at or below their reorder level, or with none left, emptiest first", () => {
    expect(
      lowStock([
        { id: "a", name: "Gin", on_hand: 5, reorder_level: 2 },
        { id: "b", name: "Lime", on_hand: 2, reorder_level: 4 },
        { id: "c", name: "Tonic", on_hand: 0, reorder_level: null },
        { id: "d", name: "Ale", on_hand: 3, reorder_level: 3 },
      ]).map((i) => i.id),
    ).toEqual(["c", "b", "d"]);
  });
});
