import { describe, expect, it } from "vitest";
import { menuPagesOf } from "./menu-map";
import { filterMoreSections, moreSections } from "./more-sections";
import { flattenNav } from "./nav-model";
import { OWNER_MENUS, OWNER_MODEL, OWNER_SETTINGS } from "./test-menus";

// As workspace-menus.ts gives them: the pages inside another page too.
const pages = [
  ...flattenNav(OWNER_MODEL),
  ...OWNER_MENUS.flatMap(menuPagesOf).flatMap((p) => [...(p.inside ?? []), p]),
];
const sections = moreSections({
  menus: OWNER_MENUS,
  settings: OWNER_SETTINGS,
  pages,
  settingsLabel: "Settings",
});
const hrefs = (items: { href: string }[]) => items.map((i) => i.href);

describe("moreSections", () => {
  it("lists the pages outside the menus first, then every menu, then Settings", () => {
    expect(sections.map((s) => s.label)).toEqual([
      undefined,
      ...OWNER_MENUS.map((m) => m.label),
      "Settings",
    ]);
    expect(hrefs(sections[0].items)).toEqual(
      expect.arrayContaining(["/app/x", "/app/x/inbox", "/app/x/assistant"]),
    );
    // Gross profit, Daily close and the others inside a Finance page are listed under Finance.
    expect(hrefs(sections[0].items).filter((h) => h.includes("/finance"))).toEqual([]);
    const finance = sections.find((s) => s.key === "finance");
    expect(hrefs(finance?.items ?? [])).toEqual(
      expect.arrayContaining(["/app/x/finance/gross-profit", "/app/x/finance/daily-close"]),
    );
  });

  it("holds every page once, except the old Today page", () => {
    const listed = sections.flatMap((s) => hrefs(s.items));
    expect(new Set(listed).size).toBe(listed.length);
    expect([...new Set(hrefs(pages))].filter((h) => !listed.includes(h))).toEqual(["/app/x/today"]);
  });
});

describe("filterMoreSections", () => {
  it("shows everything until something is typed", () => {
    expect(filterMoreSections(sections, " ")).toEqual(sections);
  });
  it("finds a page by its name, under its menu", () => {
    const found = filterMoreSections(sections, "waitl");
    expect(found.map((s) => [s.label, ...s.items.map((i) => i.label)])).toEqual([
      ["Spa", "Waitlist"],
    ]);
  });
  it("finds a menu's pages by the menu's name, and nothing for an unknown word", () => {
    expect(filterMoreSections(sections, "payroll").map((s) => s.label)).toContain("HR & Payroll");
    expect(filterMoreSections(sections, "zzz")).toEqual([]);
  });
});
