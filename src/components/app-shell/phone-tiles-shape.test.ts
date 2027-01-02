import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { managerTiles, staffTiles } from "./phone-tiles-shape";
import { OWNER_MENUS } from "./test-menus";

const allPages = { href: "/app/x/more", label: "All pages", icon: "more" as const };
const rest = { settings: "Settings", allPages };
const only = (...pages: string[]) =>
  OWNER_MENUS.map((m) => ({
    ...m,
    columns: m.columns
      .map((c) => ({ ...c, pages: c.pages.filter((p) => pages.includes(p.page!)) }))
      .filter((c) => c.pages.length),
  })).filter((m) => m.columns.length);

describe("the manager's tiles", () => {
  it("are the twelve of the owner's picture, in its order", () => {
    expect(managerTiles(OWNER_MENUS, rest).map((t) => t.label)).toEqual([
      "Operations",
      "Food & Beverage",
      "Events",
      "Rooms",
      "Spa",
      "HR & Payroll",
      "Finance",
      "Safety & Compliance",
      "Reports",
      "Departments",
      "Settings",
      "All pages",
    ]);
  });

  it("an area opens its list, and one with a single page opens the page", () => {
    const tiles = managerTiles(only("tasks", "issues", "events"), rest);
    expect(tiles.map((t) => [t.key, t.opens, t.href])).toEqual([
      ["operations", "operations", "/app/x/more"],
      ["events", null, "/app/x/events"],
      ["settings", "settings", "/app/x/more"],
      ["allpages", null, "/app/x/more"],
    ]);
  });
});

describe("the staff tiles", () => {
  const tiles = (menus = OWNER_MENUS) =>
    staffTiles({
      base: "/app/x",
      menus,
      tabs: ["/app/x/checklists", "/app/x/rota"],
      labels: { clock: "Clock", requests: "Requests" },
      allPages,
    });

  it("are the nine of the owner's picture, only those the person has, then the rest", () => {
    const menus = only("issues", "sops", "clock", "tasks", "checklists", "rota", "lostProperty");
    expect(tiles(menus).map((t) => t.label)).toEqual([
      "Clock",
      "Tasks",
      "SOPs",
      "Issues",
      "Lost property",
    ]);
    expect(
      tiles()
        .slice(0, 9)
        .map((t) => t.label),
    ).toEqual([
      "Clock",
      "Tasks",
      "Briefings",
      "Shift handovers",
      "Requests",
      "Allergy check",
      "SOPs",
      "Issues",
      "86 board",
    ]);
  });

  it("a page that joined or moved up in the menus takes no tile from one that was there", () => {
    const nine = ["clock", "tasks", "briefings", "handovers", "requests", "allergyCheck"];
    const more = ["sops", "issues", "eightySix", "maintenance", "equipment", "departments"];
    expect(
      tiles(only(...nine, ...more))
        .slice(9)
        .map((t) => t.key),
    ).toEqual(["maintenance", "equipment", "departments"]);
    expect(tiles(only("allergens", "refusals")).map((t) => t.key)).toEqual([
      "allergens",
      "refusals",
    ]);
  });

  it("more than twelve end with All pages", () => {
    expect(tiles()).toHaveLength(12);
    expect(tiles().at(-1)?.href).toBe("/app/x/more");
  });
});

describe("the line under each page's name", () => {
  const lines = (messages.app.menus as unknown as { lines: Record<string, string> }).lines;
  it("is there for every page, short, and says more than the name", () => {
    expect(Object.keys(lines).sort()).toEqual(Object.keys(messages.app.menus.pages).sort());
    for (const [key, name] of Object.entries(messages.app.menus.pages)) {
      expect(lines[key].length, key).toBeLessThanOrEqual(38);
      expect(lines[key].toLowerCase(), key).not.toBe(name.toLowerCase());
    }
    expect(new Set(Object.values(lines)).size).toBe(Object.keys(lines).length);
  });
});
