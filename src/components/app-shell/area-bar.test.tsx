import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AreaBar } from "./area-bar";
import { headerAreas, type HeaderAreaKey } from "./header-areas";
import { HEADER_LABELS } from "./test-header-labels";
import { NAV_FIXTURES, buildNavFixture } from "./test-nav-model";

let pathname = "/app/x/rota";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"]);
const areas = headerAreas(model, HEADER_LABELS.names as Record<HeaderAreaKey, string>);
const html = (open?: HeaderAreaKey) =>
  renderToStaticMarkup(
    <AreaBar areas={areas} labels={HEADER_LABELS} allPagesHref="/app/x/more" initialOpen={open} />,
  );

describe("AreaBar", () => {
  it("renders one button per area in a labelled nav, then All pages", () => {
    const markup = html();
    expect(markup).toContain('aria-label="Business areas"');
    for (const a of areas) expect(markup).toContain(`data-area-button="${a.key}"`);
    expect(markup.match(/data-area-button=/g)).toHaveLength(areas.length);
    expect(markup).toContain("All pages");
  });

  it("shows the count of the area's counted page (Approvals in Operations)", () => {
    const ops = html().match(/<button[^>]*data-area-button="operations"[\s\S]*?<\/button>/)?.[0];
    expect(ops).toContain(">13<");
  });

  it("each area is a card with its name and a short line saying what is in it (12b)", () => {
    const markup = html();
    for (const a of areas) {
      const card =
        markup.match(
          new RegExp(`<button[^>]*data-area-button="${a.key}"[\\s\\S]*?</button>`),
        )?.[0] ?? "";
      expect(card).toContain("area-card");
      const name = a.key === "fnb" ? HEADER_LABELS.names.fnb : HEADER_LABELS.short[a.key];
      expect(card).toContain(name.replace(/&/g, "&amp;"));
      expect(card).toContain(HEADER_LABELS.hints[a.key]);
    }
  });

  it("the Food & Beverage card has its whole name (owner, 17/12/2026)", () => {
    const fnb = html().match(/<button[^>]*data-area-button="fnb"[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(fnb).toContain("Food &amp; Beverage");
    expect(fnb).not.toContain("Food &amp; Bev<");
  });

  it("the open area's card is filled in its colour; the others are white cards", () => {
    pathname = "/app/x/rota";
    const markup = html();
    const people =
      markup.match(/<button[^>]*data-area-button="people"[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(people).toContain('data-active="true"');
    expect(people).toContain('aria-current="true"');
    expect(people).toContain("area-card-active");
    const ops =
      markup.match(/<button[^>]*data-area-button="operations"[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(ops).not.toContain('data-active="true"');
    expect(ops).not.toContain("area-card-active");
    expect(ops).toContain("bg-surface");
  });

  it("is a grid of cards that sits over the foot of the navy header", () => {
    const markup = html();
    expect(markup.match(/<nav[^>]*>/)?.[0]).toContain("-mt-");
    const grid = markup.match(/<div[^>]*data-area-grid[^>]*>/)?.[0] ?? "";
    expect(grid).toContain("relative grid");
    expect(grid).toContain("xl:grid-cols-8");
  });

  it("buttons say whether their dropdown is open and which panel they control", () => {
    const markup = html("people");
    const people = markup.match(/<button[^>]*data-area-button="people"[^>]*>/)?.[0] ?? "";
    expect(people).toContain('aria-expanded="true"');
    expect(people).toMatch(/aria-controls="header-menu-people"/);
    expect(markup).toContain('id="header-menu-people"');
    const ops = markup.match(/<button[^>]*data-area-button="operations"[^>]*>/)?.[0] ?? "";
    expect(ops).toContain('aria-expanded="false"');
    expect(markup).not.toContain('id="header-menu-operations"');
  });
});
