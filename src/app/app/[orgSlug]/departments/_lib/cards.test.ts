import { describe, expect, it } from "vitest";
import { SURFACE_PATTERN } from "@/core/workspace-prefs-core";
import {
  cardsForKind,
  DEPARTMENT_CARD_KEYS,
  departmentCards,
  departmentSurface,
  GENERIC_CARDS,
  ownItemsOnly,
} from "./cards";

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

describe("department pages show only that department's figures", () => {
  it("never offers cards for records with no department tag (checks, maintenance jobs)", () => {
    expect(DEPARTMENT_CARD_KEYS).not.toContain("checks");
    expect(DEPARTMENT_CARD_KEYS).not.toContain("maintenance");
    for (const kind of [
      "kitchen",
      "foh",
      "bar",
      "housekeeping",
      "maintenance",
      "reception",
      "events",
      "other",
    ]) {
      const all = keys(
        kind,
        who(ALL_MODULES, ["rota.view", "stock.count", "housekeeping.view"]),
        true,
      );
      expect(all, kind).not.toContain("checks");
      expect(all, kind).not.toContain("maintenance");
    }
  });
});

describe("ownItemsOnly: tasks and issues labelled as the person's own", () => {
  const ws = (level: string, perms: string[] = []) => ({
    workspaceLevel: level,
    permissions: new Set(perms),
  });

  it("staff always see 'your' labels", () => {
    expect(ownItemsOnly("tasks", ws("staff"))).toBe(true);
    expect(ownItemsOnly("issues", ws("staff"))).toBe(true);
    expect(ownItemsOnly("tasks", ws("staff", ["tasks.manage"]))).toBe(true);
  });

  it("leads see department labels only with the manage key that opens the department's rows", () => {
    expect(ownItemsOnly("tasks", ws("department", ["tasks.manage"]))).toBe(false);
    expect(ownItemsOnly("issues", ws("department", ["incidents.manage"]))).toBe(false);
    expect(ownItemsOnly("tasks", ws("department", ["incidents.manage"]))).toBe(true);
    expect(ownItemsOnly("issues", ws("management", ["tasks.manage"]))).toBe(true);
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
