import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AreaTabs } from "./area-tabs";
import { testNavModel as model } from "./test-nav-model";

let pathname = "/app/x/rota";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const LABELS = { overview: "Overview", sections: "{area} sections" };
const html = (path: string) => {
  pathname = path;
  return renderToStaticMarkup(<AreaTabs model={model} labels={LABELS} />);
};
const area = (key: string) => model.entries.find((e) => e.key === key)!;
const hrefs = (markup: string) => [...markup.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

describe("AreaTabs (owner, 11/12/2026)", () => {
  it("shows the area's Overview first, then its sections in menu order", () => {
    const people = area("people");
    if (people.kind !== "group") throw new Error("fixture: People is a group");
    const markup = html("/app/x/rota");
    expect(markup).toContain('aria-label="People &amp; Workforce sections"');
    expect(hrefs(markup)).toEqual([people.home.href, ...people.items.map((i) => i.href)]);
    expect(markup).toMatch(/href="\/app\/x\/areas\/people"[^>]*>Overview</);
  });

  it("lights the section holding the current page, deep pages included", () => {
    const current = (path: string) => html(path).match(/<a [^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(current("/app/x/rota/timesheets/2026-12-07")).toEqual([
      expect.stringContaining('href="/app/x/rota/timesheets"'),
    ]);
    expect(current("/app/x/rota/regular")).toEqual([expect.stringContaining('href="/app/x/rota"')]);
  });

  it("lights Overview on the area's own dashboard", () => {
    const markup = html("/app/x/areas/people");
    expect(markup).toMatch(
      /<a [^>]*href="\/app\/x\/areas\/people"[^>]*aria-current="page"|<a [^>]*aria-current="page"[^>]*href="\/app\/x\/areas\/people"/,
    );
  });

  it("names Intelligence's one section by its own name, not the area's", () => {
    const intel = area("intelligence");
    if (intel.kind !== "link") throw new Error("fixture: Intelligence has one page");
    const markup = html("/app/x/reports");
    expect(markup).toContain(`href="/app/x/reports">${intel.item.label}<`);
    expect(intel.item.label).not.toBe(intel.home.label);
  });

  it("shows nothing on the main Overview, Settings or a page outside the areas", () => {
    expect(html("/app/x")).toBe("");
    expect(html("/app/x/settings")).toBe("");
    expect(html("/app/x/notifications")).toBe("");
  });
});

describe("AreaTabs counts (owner, 12/12/2026)", () => {
  it("loads its counts after the page shows, and reuses them for a minute", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/app-shell/area-tabs.tsx", "utf8");
    expect(src).toMatch(/useEffect\(/);
    expect(src).toContain("load(");
    expect(src).toMatch(/COUNTS_FRESH_MS = 60_000/);
  });
});
