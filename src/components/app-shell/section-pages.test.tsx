import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PermissionKey } from "@/core/permissions";
import messages from "@/messages/en-GB.json";
import { AreaTabs } from "./area-tabs";
import { areaTabs, isNavItemActive, withOpenSection } from "./nav-model";
import { foodSafetyPages, staffPhoneSections, stockPages } from "./section-pages";
import { buildNavFixture } from "./test-nav-model";

let pathname = "/app/x/stock";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("./needs-provider", () => ({ useNeedsState: () => ({ status: "idle" }) }));

const base = "/app/x";
const word = (k: keyof typeof messages.app.sectionTabs) => messages.app.sectionTabs[k];
const person = (perms: PermissionKey[], modules = ["food_safety", "stock", "allergens"]) => {
  const can = (p: PermissionKey) => perms.includes(p);
  const model = buildNavFixture({
    modules,
    perms,
    frontline: true,
    approver: false,
    seeSettings: false,
  });
  return { can, model, sections: staffPhoneSections(base, can, word) };
};
const PEOPLE: Record<string, ReturnType<typeof person>> = {
  "no food safety or stock keys": person([]),
  "records temperatures and counts stock": person(["food_safety.record", "stock.count"]),
  "staff with the manager's keys": person(["food_safety.manage", "stock.manage"]),
  "food safety only": person([], ["food_safety"]),
};

describe("one row of tabs on a staff phone (owner, 01/01/2027)", () => {
  for (const [name, { can, model, sections }] of Object.entries(PEOPLE)) {
    const pages = [foodSafetyPages(can), stockPages(can)];
    for (const own of pages) {
      const before = areaTabs(model, base + own[0].path)?.tabs.map((t) => t.href) ?? [];
      // Stock is not in the menu without its keys, and its pages do not open.
      const listed = model.entries.some(
        (e) =>
          e.kind !== "soon" &&
          (e.kind === "group" ? e.items : [e.item]).some((p) => p.href === base + own[0].path),
      );
      if (!listed) continue;
      it(`${name}: ${own[0].path} holds every page of the two rows once, one lit`, () => {
        for (const page of own) {
          const here = base + page.path;
          const row = areaTabs(withOpenSection(model, sections, here), here)!.tabs;
          const hrefs = row.map((t) => t.href);
          expect(new Set(hrefs).size).toBe(hrefs.length);
          expect([...hrefs].sort()).toEqual(
            [...new Set([...before, ...own.map((p) => base + p.path)])].sort(),
          );
          for (const at of [here, `${here}/123`])
            expect(row.filter((t) => isNavItemActive(t, at)).map((t) => t.href)).toEqual([here]);
        }
      });
    }
  }

  it("starts with the section's own pages, then the rest of the area in its order", () => {
    const { model, sections } = PEOPLE["records temperatures and counts stock"];
    const row = (at: string) =>
      areaTabs(withOpenSection(model, sections, base + at), base + at)!.tabs.map((t) =>
        t.href.slice(base.length),
      );
    expect(row("/stock/waste")).toEqual([
      "/stock",
      "/stock/waste",
      "/stock/deliveries",
      "/stock/stocktakes",
      "/areas/food-beverage",
      "/restaurant",
      "/kitchen",
      "/bar",
      "/allergens",
    ]);
    expect(row("/food-safety/cleaning")).toEqual([
      "/food-safety",
      "/food-safety/cleaning",
      "/food-safety/deliveries",
      "/food-safety/haccp",
      "/food-safety/suppliers",
      "/areas/safety",
    ]);
  });

  it("leaves the row alone on every other page", () => {
    const { model, sections } = PEOPLE["records temperatures and counts stock"];
    expect(withOpenSection(model, sections, `${base}/kitchen`)).toBe(model);
    expect(withOpenSection(model, sections, `${base}/stocks`)).toBe(model);
  });

  it("marks the page on screen once in the row itself", () => {
    const { model, sections } = PEOPLE["records temperatures and counts stock"];
    pathname = "/app/x/stock/waste";
    const html = renderToStaticMarkup(
      <AreaTabs
        model={model}
        sections={sections}
        labels={{ overview: "{area} dashboard", sections: "{area} sections" }}
      />,
    );
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(
      /<a [^>]*aria-current="page"[^>]*href="\/app\/x\/stock\/waste"|<a [^>]*href="\/app\/x\/stock\/waste"[^>]*aria-current="page"/,
    );
  });
});
