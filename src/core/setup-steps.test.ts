import { describe, expect, it } from "vitest";
import { modulesSetupStep, setupSteps } from "./setup-steps";

describe("modulesSetupStep", () => {
  it("asks for a plan while nothing is granted", () => {
    expect(modulesSetupStep({ granted: 0, enabled: 0 })).toEqual({
      label: "setupPlan",
      done: false,
    });
  });
  it("asks to choose modules once some are granted but none are on", () => {
    expect(modulesSetupStep({ granted: 3, enabled: 0 })).toEqual({
      label: "setupModules",
      done: false,
    });
  });
  it("is done once any module is on", () => {
    expect(modulesSetupStep({ granted: 3, enabled: 1 })).toEqual({
      label: "setupModules",
      done: true,
    });
  });
});

describe("setupSteps", () => {
  const all = (on: boolean) => ({
    locations: on,
    team: on,
    daily_operations: on,
    rota: on,
    food_safety: on,
    stock: on,
    events: on,
    tasks: on,
    sop_library: on,
    maintenance: on,
    audits: on,
    handovers: on,
    allergens: on,
  });
  const modules = { label: "setupModules" as const, done: true };

  it("sends an owner who cannot add dishes to People, to appoint a Head Chef", () => {
    const dish = (held: string[], made = false) =>
      setupSteps({
        progress: all(made),
        enabled: new Set(["allergens"]),
        can: (p) => held.includes(p),
        modules,
      }).at(-1);
    expect(dish(["allergens.assign", "people.manage"])).toEqual({
      key: "allergens",
      done: false,
      path: "settings/people",
      note: "headChef",
    });
    expect(dish([])).toEqual({ key: "allergens", done: false, note: "headChefElse" });
    expect(dish(["allergens.manage", "allergens.assign"])).toEqual({
      key: "allergens",
      done: false,
      path: "allergens/dishes",
    });
    expect(dish(["allergens.assign"], true)).toEqual({ key: "allergens", done: true });
  });

  it("lists the business steps, then one step per switched-on module in a fixed order", () => {
    const steps = setupSteps({
      progress: all(false),
      enabled: new Set(["stock", "rota", "spa"]),
      can: () => true,
      modules,
    });
    expect(steps.map((s) => s.key)).toEqual([
      "org",
      "locations",
      "team",
      "setupModules",
      "rota",
      "stock",
    ]);
  });

  it("marks steps done from the progress and links only what the person may do", () => {
    const steps = setupSteps({
      progress: { ...all(false), locations: true, rota: true },
      enabled: new Set(["rota", "events"]),
      can: (p) => p === "events.manage",
      modules: { label: "setupPlan", done: false },
    });
    expect(steps).toEqual([
      { key: "org", done: true },
      { key: "locations", done: true },
      { key: "team", done: false },
      { key: "setupPlan", done: false },
      { key: "rota", done: true },
      { key: "events", done: false, path: "events/new" },
    ]);
  });

  it("treats a missing or failed progress answer as not done", () => {
    const steps = setupSteps({
      progress: null,
      enabled: new Set(["tasks"]),
      can: () => false,
      modules,
    });
    expect(steps.find((s) => s.key === "tasks")).toEqual({ key: "tasks", done: false });
    expect(steps.find((s) => s.key === "locations")?.done).toBe(false);
  });

  it("links the business steps for people who manage them", () => {
    const steps = setupSteps({
      progress: all(false),
      enabled: new Set(),
      can: () => true,
      modules: { label: "setupModules", done: false },
    });
    expect(steps.slice(1).map((s) => s.path)).toEqual([
      "settings/locations",
      "settings/people",
      "settings/modules",
    ]);
  });
});
