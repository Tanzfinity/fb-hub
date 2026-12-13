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

  it("the active area is marked with a gradient icon disc and a gradient line underneath", () => {
    pathname = "/app/x/rota";
    const markup = html();
    const people =
      markup.match(/<button[^>]*data-area-button="people"[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(people).toContain('data-active="true"');
    expect(people).toContain("area-active-line");
    expect(people).toContain("bg-(image:--icon-disc)");
    const ops =
      markup.match(/<button[^>]*data-area-button="operations"[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(ops).not.toContain('data-active="true"');
    expect(ops).not.toContain("area-active-line");
    // Other areas sit flat on the white row (no glass) and take the mist colour on hover;
    // their icons keep the area tint.
    expect(ops).toContain("hover:bg-mist");
    expect(ops).toContain("bg-(--area-soft)");
    expect(ops).not.toContain("glass-button");
  });

  it("is a white row with a line under the band", () => {
    const nav = html().match(/<nav[^>]*>/)?.[0] ?? "";
    expect(nav).toContain("bg-surface");
    expect(nav).toContain("border-b");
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
