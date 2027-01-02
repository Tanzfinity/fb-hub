import { describe, expect, it } from "vitest";
import { hubChecks, hubPlan, lowStock, type HubGates } from "./plan";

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
  prep: true,
  eightySix: true,
  refusals: true,
};
const NONE: HubGates = Object.fromEntries(Object.keys(ALL).map((k) => [k, false])) as HubGates;

describe("hubPlan", () => {
  it("gives the Restaurant its actions, figures and cards in board order", () => {
    const p = hubPlan("restaurant", ALL);
    expect(p.actions).toEqual(["startChecks", "logIssue", "handover"]);
    expect(p.kpis).toEqual(["covers", "bookings", "team", "checks", "issues", "eightySix"]);
    expect(p.cards).toEqual([
      "checks",
      "eightySix",
      "allergens",
      "issues",
      "team",
      "events",
      "refusals",
    ]);
  });

  it("gives the Kitchen temperatures, deliveries, cleaning, recipes, stock and HACCP", () => {
    const p = hubPlan("kitchen", ALL);
    expect(p.actions).toEqual(["recordTemperature", "recordDelivery"]);
    expect(p.kpis).toEqual([
      "prep",
      "temperatures",
      "deliveries",
      "cleaning",
      "stock",
      "eightySix",
    ]);
    expect(p.cards).toEqual([
      "prep",
      "eightySix",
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
    expect(p.actions).toEqual(["startBarSetUp", "recordRefusal", "recordWaste", "recordDelivery"]);
    expect(p.kpis).toEqual(["stock", "deliveries", "checks", "eightySix", "refusals", "till"]);
    expect(p.cards).toEqual([
      "stock",
      "eightySix",
      "deliveries",
      "checks",
      "refusals",
      "allergens",
      "team",
      "events",
    ]);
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

  it("shows the prep list, 86 board and refusals log only with their permissions (owner, 11/12/2026)", () => {
    expect(hubPlan("kitchen", { ...NONE, prep: true }).cards).toEqual(["prep"]);
    expect(hubPlan("restaurant", { ...NONE, eightySix: true }).cards).toEqual(["eightySix"]);
    const bar = hubPlan("bar", { ...NONE, refusals: true });
    expect(bar.cards).toEqual(["refusals"]);
    expect(bar.actions).toEqual(["recordRefusal"]);
    expect(hubPlan("kitchen", { ...NONE, refusals: true }).cards).toEqual([]);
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

describe("hubChecks", () => {
  const checks = ["bar", "kitchen", "restaurant", "rooms", "gone"].map((template_id) => ({
    template_id,
  }));
  const homes = [
    { id: "bar", department_id: "d1" },
    { id: "kitchen", department_id: "d2" },
    { id: "restaurant", department_id: "d3" },
    { id: "gone", department_id: "not-visible" },
  ];
  // Two with the same kind, and names say nothing: only the kind decides.
  const departments = [
    { id: "d1", kind: "bar" },
    { id: "d2", kind: "kitchen" },
    { id: "d3", kind: "foh" },
  ];
  const ids = (kind: "bar" | "restaurant") => hubChecks(kind, checks, homes, departments);

  it("keeps the hub's own department and what belongs to no department", () => {
    expect(ids("bar")).toEqual([
      { template_id: "bar", own: true },
      { template_id: "rooms", own: false },
    ]);
    expect(ids("restaurant").map((c) => c.template_id)).toEqual(["restaurant", "rooms"]);
  });
});
