import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Sidebar } from "./sidebar";
import { areaLink } from "./nav-model";
import { buildNavFixture, NAV_FIXTURES, testNavModel as model } from "./test-nav-model";

let pathname = "/app/x/rota";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const LONG_NAME = "Alexandra Constantinescu-Whitfield-Montgomery of Oakmere";
const LABELS = {
  main: "Main",
  newTab: "(opens in a new tab)",
  soon: "Soon",
  assistantTitle: "Manager Assistant AI",
  assistantCta: "Open Assistant",
};
const html = (m = model) =>
  renderToStaticMarkup(
    <Sidebar
      model={m}
      home="/app/x"
      person={{ name: LONG_NAME, role: "Duty Manager", initials: "AC" }}
      labels={LABELS}
    />,
  );

const groups = model.entries.flatMap((e) => (e.kind === "group" ? [e] : []));

describe("Sidebar", () => {
  it("is a 262 px navy column with a turquoise focus ring, hidden in print and below 1280 px", () => {
    const root = html().match(/^<div[^>]*>/)?.[0] ?? "";
    expect(root).toContain("data-sidebar");
    expect(root).toContain("w-[262px]");
    expect(root).toContain("bg-sidebar");
    expect(root).toContain("crystal-glass");
    expect(root).toContain("text-sidebar-foreground");
    expect(root).toContain("[--ring:var(--accent)]");
    expect(root).toContain("print:hidden");
    expect(root).toMatch(/\bhidden\b/);
    expect(root).toContain("xl:flex");
    expect(root).toContain("sticky");
  });

  it("shows the brand: the current mark and Taventra Hub, with Hub in turquoise", () => {
    const markup = html();
    expect(markup).toMatch(/<a [^>]*href="\/app\/x"[^>]*>.*<svg/);
    expect(markup).toMatch(/Taventra/);
    expect(markup).toMatch(/<span class="[^"]*text-accent[^"]*">Hub<\/span>/);
  });

  it("lists Overview, then the groups, then the single pages, in one main landmark", () => {
    const markup = html();
    expect(markup.match(/<nav [^>]*aria-label="Main"/g)).toHaveLength(1);
    const order = [
      "overview",
      ...model.entries.map((e) => (e.kind === "soon" ? e.label : areaLink(e).label)),
      ...model.singles.map((i) => i.label),
    ];
    let at = -1;
    for (const label of order) {
      const next = markup.indexOf(`>${label.replace("&", "&amp;")}<`, at + 1);
      expect(next, label).toBeGreaterThan(at);
      at = next;
    }
  });

  it("makes each area one link to its home, with no expand buttons (owner, 11/12/2026)", () => {
    const markup = html();
    expect(groups.length).toBeGreaterThan(2);
    expect(markup).not.toContain("aria-expanded");
    for (const g of groups) {
      expect(markup, g.label).toContain(`href="${g.home.href}"`);
      // Sections are not listed in the sidebar any more: they are tabs on the area's pages.
      for (const item of g.items)
        if (item.href !== g.home.href) expect(markup).not.toContain(`href="${item.href}"`);
    }
  });

  it("marks the area holding the current page as a turquoise pill with navy text and icon", () => {
    const current = html().match(/<a [^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('href="/app/x/areas/people"');
    expect(current[0]).toContain("bg-sidebar-active");
    expect(current[0]).toContain("text-sidebar-active-foreground");
  });

  it("keeps the approvals count, spoken and shown", () => {
    const markup = html();
    expect(markup).toContain('<span class="sr-only"> (13)</span>');
    expect(markup).toMatch(/<span aria-hidden="true" class="[^"]*"[^>]*>13<\/span>/);
  });

  it("scrolls the menu on its own and pins the foot: Properties, Settings, Help, then the person", () => {
    const markup = html();
    expect(markup).toMatch(/<div [^>]*data-sidebar-menu[^>]*class="[^"]*overflow-y-auto/);
    const foot = markup.slice(markup.indexOf("data-sidebar-foot"));
    expect(foot).not.toBe("");
    expect(model.footer.map((i) => i.label)).toEqual(["properties", "settings", "help"]);
    let at = -1;
    for (const item of model.footer) {
      const next = foot.indexOf(`href="${item.href}"`);
      expect(next, item.label).toBeGreaterThan(at);
      at = next;
    }
    expect(foot.indexOf(LONG_NAME)).toBeGreaterThan(at);
    expect(foot).toContain("Duty Manager");
    // Help opens in a new tab and says so.
    expect(foot).toMatch(/<a [^>]*target="_blank"[^>]*href="\/help"/);
    expect(foot).toContain("(opens in a new tab)");
    // Footer pages are not repeated in the scrolling menu.
    const menu = markup.slice(0, markup.indexOf("data-sidebar-foot"));
    for (const item of model.footer) expect(menu).not.toContain(`href="${item.href}"`);
  });

  it("truncates a long name with its full text as a title", () => {
    expect(html()).toMatch(new RegExp(`<p [^>]*class="[^"]*truncate[^"]*" title="${LONG_NAME}"`));
  });

  it("marks whichever area holds the current page", () => {
    pathname = "/app/x/issues";
    try {
      const current = html().match(/<a [^>]*aria-current="page"[^>]*>/g) ?? [];
      expect(current).toHaveLength(1);
      expect(current[0]).toContain('href="/app/x/areas/operations"');
    } finally {
      pathname = "/app/x/rota";
    }
  });

  it("keeps the foot compact: Properties, Settings and Help as 36 px rows (24 px minimum target)", () => {
    const foot = html().slice(html().indexOf("data-sidebar-foot"));
    for (const item of model.footer) {
      const link = foot.match(new RegExp(`<a [^>]*href="${item.href}"[^>]*>`))?.[0] ?? "";
      expect(link, item.label).toContain("min-h-9");
      expect(link).not.toContain("min-h-11");
    }
  });

  it("puts the person after the Main navigation, not inside it", () => {
    const markup = html();
    const nav = markup.slice(markup.indexOf("<nav "), markup.indexOf("</nav>"));
    expect(nav).not.toContain(LONG_NAME);
    const after = markup.slice(markup.indexOf("</nav>"));
    expect(after).toMatch(/data-sidebar-person/);
    expect(after).toContain(LONG_NAME);
    expect(after).toContain("Duty Manager");
  });

  it("has decorative scroll cues at the top and bottom of the menu, hidden until needed", () => {
    const markup = html();
    for (const edge of ["top", "bottom"]) {
      const cue = markup.match(new RegExp(`<div [^>]*data-scroll-cue="${edge}"[^>]*>`))?.[0] ?? "";
      expect(cue, edge).toContain('aria-hidden="true"');
      expect(cue).toContain('data-visible="false"');
      expect(cue).toContain("opacity-0");
      expect(cue).toContain("pointer-events-none");
      expect(cue).toContain("from-sidebar");
      expect(cue).toContain("motion-reduce:transition-none");
    }
  });

  it("floats as a rounded crystal panel inside the page margin", () => {
    const root = html().match(/^<div[^>]*>/)?.[0] ?? "";
    expect(root).toContain("rounded-3xl");
    expect(root).toContain("overflow-hidden");
    expect(root).toContain("top-3");
    expect(root).toContain("h-[calc(100dvh-1.5rem)]");
  });

  it("shows domains with no module yet as a row marked Soon, not a link or button", () => {
    const owner = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"], undefined, {
      soon: true,
    });
    const markup = html(owner);
    const row = markup.match(/<li data-soon[^>]*>(?:(?!<\/li>).)*<\/li>/)?.[0] ?? "";
    expect(row).toContain("Guests &amp; Front Office");
    expect(row).toContain(">Soon<");
    expect(row).not.toMatch(/<a |<button/);
    expect(markup.match(/<li data-soon/g)).toHaveLength(3);
  });

  it("puts a compact Manager Assistant card above the foot when the assistant is in the menu", () => {
    const owner = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"]);
    const markup = html(owner);
    const card = markup.match(/<div data-sidebar-assistant[^>]*>.*?<\/a><\/div>/)?.[0] ?? "";
    expect(card).toContain("Manager Assistant AI");
    expect(card).toMatch(/<a [^>]*href="\/app\/x\/assistant"[^>]*>Open Assistant<\/a>/);
    expect(markup.indexOf("data-sidebar-assistant")).toBeLessThan(
      markup.indexOf("data-sidebar-foot"),
    );
    const plain = buildNavFixture({ ...NAV_FIXTURES["(a) everything on, owner"], modules: [] });
    expect(html(plain)).not.toContain("data-sidebar-assistant");
  });
});
