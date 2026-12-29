import { describe, expect, it } from "vitest";
import {
  menuPagesFor,
  offersNewItem,
  searchesKind,
  SHARED_PAGES,
  type MenuScope,
} from "./department-menu";
import { DEPARTMENT_KINDS } from "./schemas";
import { SEARCH_KINDS } from "./search";

const scope = (kinds: string[], spa = false): MenuScope => ({ kinds, spa });
const extra = (s: MenuScope) =>
  [...menuPagesFor(s)].filter((p) => !SHARED_PAGES.includes(p)).sort();

describe("menuPagesFor", () => {
  it("gives every kind the shared pages", () => {
    for (const kind of [...DEPARTMENT_KINDS, "added_later"]) {
      const pages = menuPagesFor(scope([kind]));
      for (const p of SHARED_PAGES) expect(pages.has(p), `${kind} ${p}`).toBe(true);
    }
  });

  it.each<[string, string[]]>([
    [
      "foh",
      [
        "/allergens",
        "/allergens/check",
        "/allergens/menus",
        "/bar/refusals",
        "/eighty-six",
        "/events",
        "/events/tasks",
        "/restaurant",
      ],
    ],
    [
      "bar",
      [
        "/allergens",
        "/allergens/check",
        "/allergens/menus",
        "/bar",
        "/bar/refusals",
        "/eighty-six",
        "/events",
        "/events/tasks",
        "/stock",
        "/stock/deliveries",
        "/stock/order",
        "/stock/stocktakes",
        "/stock/suppliers",
        "/stock/waste",
      ],
    ],
    [
      "housekeeping",
      [
        "/housekeeping",
        "/housekeeping/assign",
        "/housekeeping/lost",
        "/housekeeping/setup",
        "/maintenance",
        "/maintenance/equipment",
      ],
    ],
    [
      "reception",
      [
        "/events",
        "/events/calendar",
        "/events/enquiries",
        "/events/invoices",
        "/events/rooms",
        "/events/settings",
        "/events/tasks",
        "/housekeeping",
        "/housekeeping/lost",
      ],
    ],
    ["maintenance", ["/maintenance", "/maintenance/equipment"]],
    [
      "events",
      [
        "/allergens",
        "/events",
        "/events/calendar",
        "/events/enquiries",
        "/events/invoices",
        "/events/rooms",
        "/events/settings",
        "/events/tasks",
      ],
    ],
    ["management", []],
    ["other", []],
    ["added_later", []],
    ["constructor", []],
  ])("adds only what fits %s", (kind, pages) => {
    expect(extra(scope([kind]))).toEqual(pages);
  });

  it("gives the kitchen food safety, stock and allergens, not the restaurant or rooms", () => {
    const pages = menuPagesFor(scope(["kitchen"]));
    for (const p of ["/kitchen", "/food-safety", "/food-safety/haccp", "/stock", "/allergens"])
      expect(pages.has(p), p).toBe(true);
    for (const p of ["/restaurant", "/bar", "/housekeeping", "/maintenance", "/spa"])
      expect(pages.has(p), p).toBe(false);
  });

  it("shows the Spa pages only to the department that runs the spa", () => {
    expect(menuPagesFor(scope(["other"])).has("/spa/diary")).toBe(false);
    expect(menuPagesFor(scope(["other"], true)).has("/spa/diary")).toBe(true);
  });

  it("gives someone with several departments the union, and the list of departments", () => {
    const pages = menuPagesFor(scope(["bar", "maintenance"]), 2);
    for (const p of ["/bar", "/maintenance", "/departments"]) expect(pages.has(p), p).toBe(true);
    expect(menuPagesFor(scope(["bar"]), 1).has("/departments")).toBe(false);
  });

  it("never lists the property-wide Today, takings or pay pages", () => {
    const all = menuPagesFor(scope([...DEPARTMENT_KINDS], true), 9);
    for (const p of ["/today", "/rota/takings", "/staff/pay", "/staff/hr-log", "/regulatory"])
      expect(all.has(p), p).toBe(false);
  });
});

describe("search and + New", () => {
  it("search every kind for people who are not limited", () => {
    for (const k of SEARCH_KINDS) expect(searchesKind(null, k)).toBe(true);
    expect(offersNewItem(null, "event")).toBe(true);
  });
  it("search only the kinds a department's menu has", () => {
    const kinds = (s: MenuScope) => SEARCH_KINDS.filter((k) => searchesKind(s, k));
    expect(kinds(scope(["other"]))).toEqual(["tasks", "procedures", "checklists", "issues"]);
    expect(kinds(scope(["other"], true))).toContain("treatments");
    expect(kinds(scope(["foh"]))).not.toContain("treatments");
    expect(kinds(scope(["housekeeping"]))).toContain("rooms");
  });
  it("offers new items that fit, and always a fault, task or leave", () => {
    const foh = scope(["foh"]);
    expect(offersNewItem(foh, "temperature")).toBe(false);
    expect(offersNewItem(foh, "waste")).toBe(false);
    expect(offersNewItem(foh, "event")).toBe(true);
    for (const k of ["task", "issue", "fault", "leave"]) expect(offersNewItem(foh, k)).toBe(true);
    expect(offersNewItem(scope(["kitchen"]), "temperature")).toBe(true);
  });
});
