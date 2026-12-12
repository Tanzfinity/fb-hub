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

  it("the active area is marked and drawn in its tint", () => {
    pathname = "/app/x/rota";
    const people = html().match(/<button[^>]*data-area-button="people"[^>]*>/)?.[0] ?? "";
    expect(people).toContain('data-active="true"');
    expect(people).toContain("bg-(--area-soft)");
    const ops = html().match(/<button[^>]*data-area-button="operations"[^>]*>/)?.[0] ?? "";
    expect(ops).not.toContain('data-active="true"');
    // Inactive areas are clear glass; the active one keeps its tint with the glass rim.
    expect(ops).toContain("glass-button");
    expect(people).toContain("glass-rim");
    expect(people).not.toContain("glass-button");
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
