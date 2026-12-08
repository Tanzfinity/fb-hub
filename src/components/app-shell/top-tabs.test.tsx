import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PermissionKey } from "@/core/permissions";
import { navItemsFor, shapeNav } from "./nav-model";
import { TopTabs, VISIBLE_AT_LG } from "./top-tabs";

let pathname = "/app/x/rota";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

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
      "maintenance",
      "audits",
    ]),
    can: (p: PermissionKey) => ["time.clock", "reports.view"].includes(p),
    frontline: false,
    approver: true,
    approvalsBadge: 13,
    seeSettings: true,
    t: (k) => k,
  }),
  {
    briefing: "Briefing",
    operations: "Operations",
    people: "People",
    fnb: "F&B",
    rooms: "Rooms",
    safety: "Safety & Compliance",
  },
);

const labels = { main: "Main", more: "More", showGroup: "Show {group} pages" };

const html = () => renderToStaticMarkup(<TopTabs model={model} labels={labels} />);

function buttonFor(markup: string, label: string) {
  const m = markup.match(
    new RegExp(`<button[^>]*>(?:(?!</button>).)*>${label}<(?:(?!</button>).)*</button>`),
  );
  return m?.[0] ?? "";
}

/** The element with this id, up to its closing tag (panels hold no nested lists). */
function panel(markup: string, id: string) {
  return markup.match(new RegExp(`<ul[^>]*id="${id}"[^>]*>(?:(?!</ul>).)*</ul>`))?.[0] ?? "";
}

const groups = model.entries.filter((e) => e.kind === "group");
const entries = [
  ...model.entries,
  ...model.singles.map((item) => ({ kind: "link" as const, item })),
];
const folding = entries.slice(VISIBLE_AT_LG);

describe("TopTabs", () => {
  it("renders one main navigation landmark", () => {
    expect(html().match(/<nav [^>]*aria-label="Main"/g)).toHaveLength(1);
  });

  it("opens each group from a button naming a panel of every page in it", () => {
    const markup = html();
    expect(groups.length).toBeGreaterThan(2);
    for (const g of groups) {
      if (g.kind !== "group") continue;
      const button = buttonFor(markup, g.label);
      expect(button, g.label).toContain('aria-expanded="false"');
      expect(button).toContain(`title="Show ${g.label} pages"`);
      const id = button.match(/aria-controls="([^"]+)"/)?.[1] ?? "missing";
      const list = panel(markup, id);
      expect(list).toContain("hidden");
      for (const item of g.items) expect(list).toContain(`href="${item.href}"`);
    }
  });

  it("marks the current page and styles its group tab as current", () => {
    const markup = html();
    const current = markup.match(/<a [^>]*aria-current="page"[^>]*>/g) ?? [];
    // Once in the People panel; again in More only if People folds at 1024px.
    expect(current.length).toBeGreaterThanOrEqual(1);
    for (const a of current) expect(a).toContain('href="/app/x/rota"');
    const people = buttonFor(markup, "People");
    expect(people).toContain("bg-hero");
    expect(people).toContain("text-hero-foreground");
    // The panel is closed, so the tab itself tells screen readers it holds the current page.
    expect(people).toContain('aria-current="true"');
    expect(buttonFor(markup, "Operations")).not.toBe("");
    expect(buttonFor(markup, "Operations")).not.toContain("bg-hero");
  });

  it("shows the approvals count as an ink pill with a spoken count", () => {
    const markup = html();
    expect(markup).toMatch(/<span [^>]*class="[^"]*bg-ink[^"]*"[^>]*>13<\/span>/);
    expect(markup).toContain('<span class="sr-only"> (13)</span>');
  });

  it("folds the last tabs into More below 1280px and loses no page", () => {
    const markup = html();
    expect(folding.length).toBeGreaterThan(0);
    const more = buttonFor(markup, "More");
    expect(more).not.toBe("");
    const wrapper = markup.match(/<li class="([^"]*)"[^>]*>(?:(?!<\/li>).)*?>More</)?.[1] ?? "";
    expect(wrapper).toContain("xl:hidden");
    const morePanel = markup.match(
      new RegExp(`<div[^>]*id="${more.match(/aria-controls="([^"]+)"/)?.[1]}"[^>]*>.*?</div>`),
    )?.[0];
    expect(morePanel).toBeTruthy();
    for (const entry of folding) {
      const hrefs = entry.kind === "group" ? entry.items.map((i) => i.href) : [entry.item.href];
      for (const href of hrefs) expect(morePanel).toContain(`href="${href}"`);
    }
    // Every page is in the tabs (or their panels); folded ones are hidden only below xl.
    const all = [
      ...model.pinned,
      ...model.entries.flatMap((e) => (e.kind === "group" ? e.items : [e.item])),
      ...model.singles,
    ];
    for (const item of all) expect(markup).toContain(`href="${item.href}"`);
    expect(markup).toMatch(/class="hidden xl:block"/);
  });

  it("lights More when the current page is a folded one-page tab", () => {
    pathname = "/app/x/reports";
    try {
      const folded = folding.some((e) => e.kind === "link" && e.item.href === "/app/x/reports");
      expect(folded).toBe(true);
      const more = buttonFor(html(), "More");
      expect(more).toContain("bg-hero");
      expect(more).toContain('aria-current="true"');
    } finally {
      pathname = "/app/x/rota";
    }
  });

  it("keeps footer pages out of the tabs (they live in the account menu)", () => {
    const markup = html();
    for (const item of model.footer) expect(markup).not.toContain(`href="${item.href}"`);
  });
});
