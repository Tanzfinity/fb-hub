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

  it("shows nothing on Overview, Today, Settings or a page outside the areas (owner, 21/12/2026)", () => {
    expect(html("/app/x")).toBe("");
    expect(html("/app/x/today")).toBe("");
    expect(html("/app/x/settings")).toBe("");
    expect(html("/app/x/notifications")).toBe("");
  });
});

describe("AreaTabs counts (owner, 12/12/2026)", () => {
  it("loads its counts after the page shows, through the store that keeps them a minute", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/app-shell/area-tabs.tsx", "utf8");
    expect(src).toMatch(/useEffect\(/);
    expect(src).toContain("shellCounts.tabs(");
    const store = readFileSync("src/components/app-shell/shell-counts.ts", "utf8");
    expect(store).toMatch(/SHELL_COUNTS_FRESH_MS = 60_000/);
  });

  it("marks a tab late when the loader names it, so its count turns soft red (Option A)", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/app-shell/area-tabs.tsx", "utf8");
    expect(src).toMatch(/late: !dashboard && late\.includes\(item\.href\)/);
    const loader = readFileSync("src/components/app-shell/tab-counts-server.ts", "utf8");
    expect(loader).toContain("countsFrom(");
    const { countsFrom } = await import("./tab-counts");
    const item = { link: "/app/x/tasks/1", snoozed_until: null, kind: "task_overdue" };
    const at = (due_at: string) => ({ items: [{ ...item, due_at }], own: 0, at: 1 });
    const now = Date.parse("2026-12-22T12:00:00Z");
    const late = (due: string) => countsFrom(at(due), ["/app/x/tasks"], "/app/x", now).late;
    expect(late("2026-12-21T12:00:00Z")).toEqual(["/app/x/tasks"]);
    expect(late("2026-12-23T12:00:00Z")).toEqual([]);
  });
});

describe("AreaTabs counts never hold up saves (owner, 15/12/2026)", () => {
  it("reads the counts with a plain GET, not a server action (actions run one at a time)", async () => {
    const { readFileSync, existsSync } = await import("node:fs");
    const shell = readFileSync("src/components/app-shell/app-shell.tsx", "utf8");
    expect(shell).not.toContain("loadTabCounts");
    expect(shell).toMatch(/countsUrl=\{`\/app\/\$\{workspace\.organisation\.slug\}\/tab-counts`\}/);
    // The header badges ride on the same GET (17/12/2026), not on a database call per page.
    expect(shell).not.toContain("countApprovals(");
    expect(shell).not.toContain("regulatoryBadgeCount(");
    const actions = readFileSync("src/components/app-shell/needs-you-actions.ts", "utf8");
    expect(actions).not.toContain("loadTabCounts");
    expect(existsSync("src/app/app/[orgSlug]/tab-counts/route.ts")).toBe(true);
  });
});

describe("Pages that read the Action Centre give their list to the tabs (22/12/2026)", () => {
  it("every such page renders TabCountsFromPage, and the tabs do not ask there", async () => {
    const { readFileSync } = await import("node:fs");
    const { pageReadsActionCentre } = await import("./tab-counts");
    for (const [path, file] of [
      ["/app/x/actions", "actions/page.tsx"],
      ["/app/x/sops", "sops/page.tsx"],
      ["/app/x/areas/people", "areas/[area]/page.tsx"],
    ]) {
      expect(pageReadsActionCentre(path)).toBe(true);
      expect(readFileSync(`src/app/app/[orgSlug]/${file}`, "utf8")).toContain("<TabCountsFromPage");
    }
    const src = readFileSync("src/components/app-shell/area-tabs.tsx", "utf8");
    // People whose home is their department use the shared read, so nothing is read for them here.
    const given = readFileSync("src/components/app-shell/tab-counts-from-page.tsx", "utf8");
    expect(given).toMatch(/if \(await loadMenuScope\(ws\)\) return null/);
    // Signing out drops one person's counts before the next person's.
    const provider = readFileSync("src/components/app-shell/shell-counts-provider.tsx", "utf8");
    expect(provider).toMatch(/useEffect\(\(\) => \(\) => shellCounts\.clear\(\), \[\]\)/);
    expect(src).toMatch(/if \(readsItself\) show\(shellCounts\.known/);
  });
});

describe("AreaTabs sub-menu row (owner, 12/12/2026)", () => {
  const withLead = (path: string) => {
    pathname = path;
    return renderToStaticMarkup(
      <AreaTabs model={model} labels={LABELS} lead={<span data-lead>Oakmere</span>} />,
    );
  };
  it("starts the row with the property picker, before the tabs", () => {
    const markup = withLead("/app/x/rota");
    expect(markup.indexOf("data-lead")).toBeGreaterThan(-1);
    expect(markup.indexOf("data-lead")).toBeLessThan(markup.indexOf("<nav"));
  });
  it("still shows the property picker on pages outside the areas", () => {
    const markup = withLead("/app/x/settings");
    expect(markup).toContain("data-lead");
    expect(markup).not.toContain("<nav");
  });
  it("the separate date row is gone from the shell", async () => {
    const { readFileSync } = await import("node:fs");
    const shell = readFileSync("src/components/app-shell/app-shell.tsx", "utf8");
    expect(shell).not.toContain("formatLongDate(new Date())");
    // 12b (owner, 17/12/2026): the site picker moved up into the navy header.
    expect(shell).not.toMatch(/lead=\{propertyPicker\(\)\}/);
    expect(shell).toContain('propertyPicker("navy")');
  });
  it("12b header: large search, Regulatory for those who see it, the phone keeps its picker", async () => {
    const { readFileSync } = await import("node:fs");
    const shell = readFileSync("src/components/app-shell/app-shell.tsx", "utf8");
    expect(shell).toMatch(/<SearchPopover[\s\S]{0,80}size="large"/);
    expect(shell).toMatch(/seesRegulatory \? \(\s*<RegulatoryLink/);
    expect(shell).toContain("<PhoneContext>{propertyPicker()}</PhoneContext>");
  });
});

describe("AreaTabs dashboard tab name (owner, 12/12/2026)", () => {
  it("names the first tab after the area, with the short area name", () => {
    pathname = "/app/x/rota";
    const markup = renderToStaticMarkup(
      <AreaTabs
        model={model}
        labels={{ ...LABELS, overview: "{area} dashboard" }}
        names={{ people: "People" }}
      />,
    );
    expect(markup).toMatch(/href="\/app\/x\/areas\/people"[^>]*>People dashboard</);
  });
});
