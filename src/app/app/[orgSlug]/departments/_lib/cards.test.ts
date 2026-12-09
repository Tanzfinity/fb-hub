import { describe, expect, it } from "vitest";
import { SURFACE_PATTERN } from "@/core/workspace-prefs-core";
import { cardsForKind, departmentCards, departmentSurface, GENERIC_CARDS } from "./cards";

const ALL_MODULES = [
  "rota",
  "tasks",
  "briefings",
  "incidents",
  "daily_operations",
  "housekeeping",
  "maintenance",
  "food_safety",
  "allergens",
  "stock",
  "events",
  "sop_library",
];
const who = (modules: string[] = ALL_MODULES, perms: string[] = []) => ({
  enabledModules: new Set(modules),
  permissions: new Set(perms),
});
const keys = (kind: string, w = who(), manages = false) =>
  departmentCards(kind, w, manages).map((c) => c.key);

describe("department pages: cards by kind", () => {
  it("a kitchen gets food safety and allergens; a bar gets stock but not food safety", () => {
    const kitchen = keys("kitchen", who(ALL_MODULES, ["rota.view", "stock.count"]));
    expect(kitchen).toContain("food_safety");
    expect(kitchen).toContain("allergens");
    const bar = keys("bar", who(ALL_MODULES, ["rota.view", "stock.count"]));
    expect(bar).toContain("stock");
    expect(bar).not.toContain("food_safety");
  });

  it("housekeeping gets the rooms card only with a housekeeping permission", () => {
    expect(keys("housekeeping")).not.toContain("rooms");
    expect(keys("housekeeping", who(ALL_MODULES, ["housekeeping.clean"]))).toContain("rooms");
  });

  it("any other kind, including one added later, falls back to the generic set", () => {
    for (const kind of ["other", "management", "spa", "golf", "constructor", "__proto__"])
      expect(cardsForKind(kind), kind).toEqual(GENERIC_CARDS);
  });

  it("a card needs its module; nothing shows with every module off", () => {
    expect(keys("kitchen", who([], ["rota.view", "stock.count"]))).toEqual([]);
    expect(keys("kitchen", who(["tasks"]))).toEqual(["tasks"]);
  });

  it("the rota card needs rota.view or rota.manage", () => {
    expect(keys("foh", who(["rota"]))).toEqual([]);
    expect(keys("foh", who(["rota"], ["rota.view"]))).toEqual(["on_shift"]);
  });

  it("manage controls come first, and only for someone who runs the department", () => {
    expect(keys("bar", who(["tasks"]), true)).toEqual(["manage", "tasks"]);
    expect(keys("bar", who(["tasks"]), false)).toEqual(["tasks"]);
  });
});

describe("departmentSurface", () => {
  it("is a valid preference surface for every kind, and safe for odd values", () => {
    for (const kind of ["kitchen", "foh", "other", "Bad Kind!", ""]) {
      expect(departmentSurface(kind)).toMatch(SURFACE_PATTERN);
    }
    expect(departmentSurface("Bad Kind!")).toBe("page:department/other");
  });
});
