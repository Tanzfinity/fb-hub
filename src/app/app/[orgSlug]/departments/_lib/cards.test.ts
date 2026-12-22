import { describe, expect, it } from "vitest";
import { layoutFor, preferenceDocSchema, SURFACE_PATTERN } from "@/core/workspace-prefs-core";
import {
  cardsForKind,
  DEPARTMENT_CARD_KEYS,
  departmentCards,
  departmentSurface,
  GENERIC_CARDS,
  ownItemsOnly,
  quickButtons,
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
  "handovers",
  "pms",
  "spa",
];
const ALL_PERMISSIONS = [
  "rota.view",
  "stock.count",
  "housekeeping.view",
  "food_safety.record",
  "fnb.prep",
  "fnb.refusals_record",
  "pms.view",
  "spa.view",
  "spa.book",
];
const who = (modules: string[] = ALL_MODULES, perms: string[] = []) => ({
  enabledModules: new Set(modules),
  permissions: new Set(perms),
});
const everything = () => who(ALL_MODULES, ALL_PERMISSIONS);
const keys = (kind: string, w = who(), manages = false, spa = false) =>
  departmentCards(kind, w, manages, spa).map((c) => c.key);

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

  it("each kind starts with the work its manager opens the page for", () => {
    const first = (kind: string, spa = false) => keys(kind, everything(), false, spa).slice(0, 5);
    expect(first("foh")).toEqual(["covers", "events", "briefings", "eighty_six", "allergens"]);
    expect(first("kitchen")).toEqual(["prep", "food_safety", "allergens", "eighty_six", "stock"]);
    expect(first("bar").slice(0, 3)).toEqual(["stock", "eighty_six", "refusals"]);
    expect(first("housekeeping").slice(0, 3)).toEqual(["rooms", "faults", "lost_property"]);
    expect(first("reception").slice(0, 4)).toEqual(["arrivals", "rooms", "handovers", "events"]);
    expect(first("maintenance").slice(0, 2)).toEqual(["jobs", "services"]);
    expect(first("events").slice(0, 2)).toEqual(["events", "events_upcoming"]);
    expect(first("other").slice(0, 3)).toEqual(["tasks", "briefings", "issues"]);
  });

  it("a department linked to a spa gets the spa cards, whatever its kind", () => {
    for (const kind of ["other", "management", "foh"])
      expect(keys(kind, everything(), false, true).slice(0, 7), kind).toEqual([
        "spa_arrivals",
        "spa_gaps",
        "spa_waitlist",
        "spa_clashes",
        "spa_charges",
        "on_shift",
        "tasks",
      ]);
    expect(keys("other", everything()).some((k) => k.startsWith("spa_"))).toBe(false);
  });

  it("spa cards need the module and a spa permission; charges need spa.book", () => {
    const spa = (perms: string[], modules = ALL_MODULES) =>
      keys("other", who(modules, perms), false, true).filter((k) => k.startsWith("spa_"));
    expect(spa(["spa.view"])).toEqual(["spa_arrivals", "spa_gaps", "spa_waitlist", "spa_clashes"]);
    expect(spa(["spa.consult"])).toEqual(["spa_arrivals", "spa_gaps", "spa_clashes"]);
    expect(spa(["spa.book"])).toContain("spa_charges");
    expect(spa([])).toEqual([]);
    expect(spa(["spa.book"], ["tasks"])).toEqual([]);
  });

  it("who is on shift is a card for a spa only: elsewhere the first panel is the rota", () => {
    expect(keys("other", who(["rota"], ["rota.view"]), false, true)).toEqual(["on_shift"]);
    expect(keys("other", who(["rota"]), false, true)).toEqual([]);
    for (const kind of ["kitchen", "foh", "bar", "other"])
      expect(keys(kind, everything()), kind).not.toContain("on_shift");
  });

  it("covers need the rota or events, each with its own permission", () => {
    const covers = (modules: string[], perms: string[]) =>
      keys("foh", who(modules, perms)).includes("covers");
    expect(covers(["rota"], ["rota.view"])).toBe(true);
    expect(covers(["events"], ["events.view"])).toBe(true);
    expect(covers(["events"], ["rota.view"])).toBe(false);
    expect(covers(["rota"], ["events.manage"])).toBe(false);
  });

  it("the manage links come last, and only for someone who runs the department", () => {
    expect(keys("bar", who(["tasks"]), true)).toEqual(["tasks", "manage"]);
    expect(keys("bar", who(["tasks"]), false)).toEqual(["tasks"]);
  });
});

describe("layouts saved before the department home", () => {
  const allowed = departmentCards("kitchen", everything(), true);
  const none = { doc: null, mandatoryKeys: ["manage"], source: null };

  it("keep their order, ignore cards that are gone, and get the new ones after", () => {
    const shown = layoutFor(allowed, none, {
      order: ["manage", "issues", "on_shift", "long_gone", "tasks"],
      hidden: ["allergens", "on_shift", "long_gone"],
    }).map((c) => c.key);
    expect(shown.slice(0, 3)).toEqual(["manage", "issues", "tasks"]);
    expect(shown).toEqual(expect.arrayContaining(["prep", "eighty_six", "food_safety"]));
    expect(shown).not.toContain("allergens");
    expect(shown).not.toContain("on_shift");
  });

  it("every key can be saved", () => {
    expect(
      preferenceDocSchema.safeParse({ order: [...DEPARTMENT_CARD_KEYS], hidden: [] }).success,
    ).toBe(true);
  });
});

describe("records with no department (whole property)", () => {
  it("only the kinds that work from them get those cards", () => {
    const kindsWith = (key: string) =>
      [
        "kitchen",
        "foh",
        "bar",
        "housekeeping",
        "maintenance",
        "reception",
        "events",
        "management",
        "other",
      ].filter((k) => (keys(k, everything(), true) as string[]).includes(key));
    expect(kindsWith("jobs")).toEqual(["maintenance"]);
    expect(kindsWith("services")).toEqual(["maintenance"]);
    expect(kindsWith("faults")).toEqual(["housekeeping"]);
    expect(kindsWith("lost_property")).toEqual(["housekeeping"]);
    expect(kindsWith("refusals")).toEqual(["bar"]);
    expect(kindsWith("food_safety")).toEqual(["kitchen"]);
    expect(kindsWith("arrivals")).toEqual(["reception"]);
    expect(kindsWith("stock")).toEqual(["kitchen", "bar"]);
    expect(kindsWith("checks")).toEqual([]);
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

describe("quick buttons", () => {
  const names = (kind: string, modules: string[], perms: string[], spa = false) =>
    quickButtons(kind, who(modules, perms), "d1", "2026-12-22", spa).map((b) => b.key);

  it("a spa: new booking, full diary, rota", () => {
    expect(
      quickButtons("other", who(["spa", "rota"], ["spa.book", "rota.view"]), "d1", "x", true),
    ).toEqual([
      { key: "newBooking", path: "/spa/diary#spa-book" },
      { key: "fullDiary", path: "/spa/diary" },
      { key: "rota", path: "/rota?dept=d1" },
    ]);
    expect(names("other", ["spa"], ["spa.view"], true)).toEqual(["fullDiary"]);
  });

  it("a restaurant: full rota, and edit rota only with rota.manage", () => {
    expect(names("foh", ["rota"], ["rota.view"])).toEqual(["fullRota"]);
    expect(names("foh", ["rota"], ["rota.view", "rota.manage"])).toEqual(["fullRota", "editRota"]);
    expect(names("foh", [], ["rota.manage"])).toEqual([]);
  });

  it("nothing shows without its module and permission, and never more than three", () => {
    const kinds = ["kitchen", "bar", "housekeeping", "reception", "maintenance", "events", "other"];
    const perms = [...ALL_PERMISSIONS, "handovers.write", "events.manage", "maintenance.report"];
    for (const kind of [...kinds, "spa", "constructor"]) {
      expect(names(kind, [], perms), kind).toEqual([]);
      const all = names(kind, ALL_MODULES, perms);
      expect(all.length, kind).toBeGreaterThan(0);
      expect(all.length, kind).toBeLessThanOrEqual(3);
    }
    // A kind called "spa" is not a spa: only the link in the spa's settings is.
    expect(names("spa", ALL_MODULES, perms)).not.toContain("newBooking");
  });
});
