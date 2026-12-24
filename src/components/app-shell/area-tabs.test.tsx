import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AreaTabs } from "./area-tabs";
import type { NeedsState } from "./needs-store";
import { needsReadFor } from "./tab-counts";
import { testNavModel as model } from "./test-nav-model";

let pathname = "/app/x/rota";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
let state: NeedsState = { status: "idle" };
vi.mock("./needs-provider", () => ({ useNeedsState: () => state }));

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

describe("AreaTabs counts (24/12/2026: from the one shared list)", () => {
  it("shows each tab's count, red when something there is late; none until the list is here", () => {
    const counted = () =>
      renderToStaticMarkup(
        <AreaTabs model={model} labels={{ ...LABELS, count: "{count} to do" }} />,
      );
    pathname = "/app/x/rota";
    expect(counted()).not.toContain("to do");
    state = {
      status: "ready",
      at: 1,
      readAt: 1,
      items: [],
      counts: { "/app/x/rota": 3, "/app/x/tasks": 9 },
      late: ["/app/x/rota"],
    };
    const markup = counted();
    state = { status: "failed", at: 1 };
    expect(markup.match(/to do/g)).toHaveLength(1);
    expect(markup).toContain("3 to do");
    expect(counted()).not.toContain("to do");
  });

  it("reads through plain GET routes, never a server action or the layout (they hold up saves)", () => {
    const shell = readFileSync("src/components/app-shell/app-shell.tsx", "utf8");
    expect(shell).toMatch(/countsUrl=\{`\/app\/\$\{workspace\.organisation\.slug\}\/tab-counts`\}/);
    expect(shell).toContain("url={`${base}/needs`}");
    expect(shell).not.toContain("countApprovals(");
    expect(shell).not.toContain("regulatoryBadgeCount(");
  });
});

describe("no page view reads the Action Centre twice", () => {
  it("every page that reads it hands its list over, and the shell does not ask there", () => {
    for (const [path, file] of [
      ["/app/x", "page.tsx"],
      ["/app/x/inbox", "inbox/page.tsx"],
      ["/app/x/today", "today/page.tsx"],
      ["/app/x/actions", "actions/page.tsx"],
      ["/app/x/sops", "sops/page.tsx"],
      ["/app/x/areas/people", "areas/[area]/page.tsx"],
    ]) {
      expect(needsReadFor(undefined, path)).toBe("none");
      expect(readFileSync(`src/app/app/[orgSlug]/${file}`, "utf8")).toContain("<NeedsFromPage");
    }
    for (const path of ["/app/x/rota", "/app/x/actions/1", "/app/x/today-old", "/app/x/sops/1"])
      expect(needsReadFor(undefined, path)).toBe("kept");
  });

  it("reads afresh on the first page after Approvals, so the number follows decisions", () => {
    expect(needsReadFor("/app/x/approvals/leave", "/app/x/rota")).toBe("fresh");
    expect(needsReadFor("/app/x/approvals", "/app/x")).toBe("none");
    expect(needsReadFor("/app/x/approvals", "/app/x/approvals/leave")).toBe("kept");
    expect(needsReadFor("/app/x/approvals-old", "/app/x/rota")).toBe("kept");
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
  it("shows only on staff phones: everyone else has the menus (24/12/2026)", () => {
    const shell = readFileSync("src/components/app-shell/app-shell.tsx", "utf8");
    expect(shell).toMatch(/isStaff \? \(\s*<div className="md:hidden">\s*<AreaTabs/);
    expect(shell.match(/<AreaTabs/g)).toHaveLength(1);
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
