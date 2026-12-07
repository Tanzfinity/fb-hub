import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PermissionKey } from "@/core/permissions";
import { navItemsFor, shapeNav } from "./nav-model";
import { SidebarNav } from "./sidebar-nav";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/rota" }));

const model = shapeNav(
  navItemsFor({
    base: "/app/x",
    modules: new Set([
      "tasks",
      "briefings",
      "incidents",
      "food_safety",
      "allergens",
      "rota",
      "time_attendance",
      "staff",
      "reporting",
    ]),
    can: (p: PermissionKey) => ["time.clock", "reports.view"].includes(p),
    frontline: false,
    approver: true,
    approvalsBadge: 13,
    seeSettings: true,
    t: (k) => k,
  }),
  {
    shift: "Shift",
    safety: "Safety",
    people: "People",
    property: "Property",
    knowHow: "Know-how",
    reports: "Reports",
  },
);

const labels = {
  main: "Main",
  showGroup: "Show {group} pages",
  hideGroup: "Hide {group} pages",
  newTab: "(opens in a new tab)",
};

const html = () => renderToStaticMarkup(<SidebarNav model={model} labels={labels} />);

/** The opening tag of the first element whose text or attributes include `marker`. */
function buttonFor(markup: string, label: string) {
  const m = markup.match(
    new RegExp(`<button[^>]*>(?:(?!</button>).)*${label}(?:(?!</button>).)*</button>`),
  );
  return m?.[0] ?? "";
}

function panel(markup: string, id: string) {
  return markup.match(new RegExp(`<ul[^>]*id="${id}"[^>]*>`))?.[0] ?? "";
}

describe("SidebarNav", () => {
  it("renders one main navigation landmark", () => {
    expect(html().match(/<nav [^>]*aria-label="Main"/g)).toHaveLength(1);
  });

  it("opens the group holding the current page and closes the others", () => {
    const markup = html();
    const people = buttonFor(markup, "People");
    expect(people).toContain('aria-expanded="true"');
    const peopleId = people.match(/aria-controls="([^"]+)"/)?.[1] ?? "missing";
    expect(panel(markup, peopleId)).not.toMatch(/class="[^"]*(?<![:\w-])hidden/);

    const safety = buttonFor(markup, "Safety");
    expect(safety).toContain('aria-expanded="false"');
    expect(safety).toContain('title="Show Safety pages"');
    const safetyId = safety.match(/aria-controls="([^"]+)"/)?.[1] ?? "missing";
    expect(panel(markup, safetyId)).toMatch(/class="[^"]*(?<![:\w-])hidden/);
    expect(peopleId).not.toBe(safetyId);
  });

  it("shows a one-page group as a plain link", () => {
    const markup = html();
    expect(buttonFor(markup, "Reports")).toBe("");
    expect(markup).toMatch(/<a [^>]*href="\/app\/x\/reports"/);
  });

  it("marks the current page and shows the approvals count", () => {
    const markup = html();
    const current = markup.match(/<a [^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('href="/app/x/rota"');
    expect(current[0]).toContain("bg-hero");
    expect(current[0]).toContain("text-hero-foreground");
    const others = markup.match(/<a [^>]*>/g)?.filter((a) => !a.includes("aria-current")) ?? [];
    expect(others.length).toBeGreaterThan(0);
    for (const a of others) expect(a).not.toContain("font-bold");
    expect(markup).toMatch(/<span [^>]*class="[^"]*bg-ink[^"]*"[^>]*>13<\/span>/);
    expect(markup).not.toContain("after:w-[3px]");
    expect(markup).toContain('<span class="sr-only"> (13)</span>');
  });

  it("keeps the icon-only rules for the collapsed sidebar", () => {
    const current = html().match(/<a [^>]*aria-current="page"[^>]*>/)?.[0] ?? "";
    expect(current).toContain("collapsed:justify-center");
    expect(current).toContain("collapsed:px-0");
    const markup = html();
    expect(markup).toContain("collapsed:sr-only");
    expect(markup).toMatch(/class="collapsed:hidden bg-ink/);
  });

  it("opens Help in a new tab and says so", () => {
    const markup = html();
    const help = markup.match(/<a [^>]*href="\/help"[^>]*>(?:(?!<\/a>).)*<\/a>/)?.[0] ?? "";
    expect(help).toContain('target="_blank"');
    expect(help).toContain('rel="noopener"');
    expect(help).toContain("(opens in a new tab)");
  });

  it("shows every group's pages when JavaScript is off", () => {
    const markup = html();
    expect(markup).toMatch(
      /<noscript><style>\[data-nav-panel\]\{display:flex!important\}<\/style><\/noscript>/,
    );
    expect(markup.match(/data-nav-panel/g)?.length).toBeGreaterThan(2);
  });

  it("renders on the server without browser storage", () => {
    expect(typeof globalThis.localStorage).toBe("undefined");
    expect(html()).toContain("Shift");
  });
});
