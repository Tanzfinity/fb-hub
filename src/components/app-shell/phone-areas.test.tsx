import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { headerAreas, type HeaderAreaKey } from "./header-areas";
import type { NeedsYouState } from "./header-menu-state";
import { AreaSheetBody, PhoneAreaTiles } from "./phone-areas";
import { HEADER_LABELS } from "./test-header-labels";
import { NAV_FIXTURES, buildNavFixture } from "./test-nav-model";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x" }));

const model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"]);
const areas = headerAreas(model, HEADER_LABELS.names as Record<HeaderAreaKey, string>);
const tiles = () => renderToStaticMarkup(<PhoneAreaTiles areas={areas} labels={HEADER_LABELS} />);
const tileOf = (markup: string, key: string) =>
  markup.match(new RegExp(`<button[^>]*data-area-tile="${key}"[\\s\\S]*?</button>`))?.[0] ?? "";
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/'/g, "&#x27;");
const people = areas.find((a) => a.key === "people")!;
const sheet = (state: NeedsYouState) =>
  renderToStaticMarkup(
    <AreaSheetBody
      area={people}
      labels={HEADER_LABELS}
      titleId="t"
      needsYou={state}
      onRetry={() => {}}
      onClose={() => {}}
    />,
  );

describe("PhoneAreaTiles", () => {
  it("draws one tile per area, in header order, in a labelled nav (phones only)", () => {
    const markup = tiles();
    expect(markup).toContain('aria-label="Business areas"');
    expect(markup).toMatch(/<nav[^>]*class="[^"]*md:hidden/);
    const keys = [...markup.matchAll(/data-area-tile="([a-z]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(areas.map((a) => a.key));
  });

  it("each tile is in its area's colours and opens a dialog", () => {
    const markup = tiles();
    for (const a of areas) {
      const tile = tileOf(markup, a.key);
      expect(tile).toContain(`area-${a.key}`);
      expect(tile).toContain('aria-haspopup="dialog"');
      expect(tile).toContain('aria-expanded="false"');
      expect(tile).toContain(esc(HEADER_LABELS.short[a.key]));
    }
  });

  it("a tile shows its counted page's number (Approvals in Operations)", () => {
    expect(tileOf(tiles(), "operations")).toContain(">13<");
  });

  it("tiles are at least 44 px tall", () => {
    expect(tileOf(tiles(), "people")).toMatch(/min-h-\[(4[4-9]|[5-9]\d)px\]|min-h-1[1-9]/);
  });
});

describe("AreaSheetBody", () => {
  it("has the area's name as its title, a close button and the dashboard link first", () => {
    const markup = sheet({ status: "ready", items: [] });
    expect(markup).toMatch(/<h2[^>]*id="t"[^>]*>[\s\S]*People/);
    expect(markup).toContain('aria-label="Close"');
    const dash = markup.match(/<a[^>]*href="([^"]+)"[^>]*>[^<]*Open People &amp; Pay dashboard/);
    expect(dash?.[1]).toBe(people.home.href);
    expect(markup.indexOf("Open People &amp; Pay dashboard")).toBeLessThan(
      markup.indexOf(`href="${people.pages[0].href}"`),
    );
  });

  it("draws the dashboard link as glass tinted in the area colour, with dark text", () => {
    const link =
      sheet({ status: "ready", items: [] }).match(
        /<a[^>]*>[^<]*Open People &amp; Pay dashboard/,
      )?.[0] ?? "";
    expect(link).toContain("glass-tint");
    expect(link).toContain("[--tint:var(--area)]");
    expect(link).not.toContain("text-white");
  });

  it("lists every page of the area", () => {
    const markup = sheet({ status: "ready", items: [] });
    for (const p of people.pages) expect(markup).toContain(`href="${p.href}"`);
  });

  it("shows only the top Needs you item", () => {
    const markup = sheet({
      status: "ready",
      items: [
        { title: "First", detail: "Due now", href: "/a", urgent: true },
        { title: "Second", detail: "Later", href: "/b", urgent: false },
      ],
    });
    expect(markup).toContain(HEADER_LABELS.needsYou);
    expect(markup).toContain("First");
    expect(markup).not.toContain("Second");
  });

  it("says when nothing needs you, while loading, and offers a retry on error", () => {
    expect(sheet({ status: "ready", items: [] })).toContain(HEADER_LABELS.nothingNeedsYou);
    expect(sheet({ status: "loading" })).toContain(HEADER_LABELS.loading);
    const err = sheet({ status: "error" });
    expect(err).toContain(esc(HEADER_LABELS.loadError));
    expect(err).toContain(HEADER_LABELS.retry);
  });
});
