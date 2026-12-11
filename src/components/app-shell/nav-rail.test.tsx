import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NavRail } from "./nav-rail";
import { areaLink } from "./nav-model";
import { testNavModel as model } from "./test-nav-model";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/rota" }));

const html = () =>
  renderToStaticMarkup(
    <NavRail
      model={model}
      home="/app/x"
      labels={{ main: "Main", brand: "Taventra Hub", newTab: "(opens in a new tab)" }}
    />,
  );

const areas = model.entries.flatMap((e) => (e.kind === "soon" ? [] : [e]));
const linkTo = (markup: string, href: string) =>
  markup.match(new RegExp(`<a [^>]*href="${href}"[^>]*>.*?</a>`))?.[0] ?? "";

describe("NavRail", () => {
  it("is a 72 px navy rail shown from 768 to 1279 px, with a turquoise focus ring", () => {
    const root = html().match(/^<div[^>]*>/)?.[0] ?? "";
    expect(root).toContain("data-rail");
    expect(root).toContain("w-[72px]");
    expect(root).toContain("bg-sidebar");
    expect(root).toContain("crystal-glass");
    expect(root).toContain("md:flex");
    expect(root).toContain("xl:hidden");
    expect(root).toContain("[--ring:var(--accent)]");
    expect(root).toContain("print:hidden");
  });

  it("links the brand mark home with the product name", () => {
    expect(html()).toMatch(
      /<a [^>]*aria-label="Taventra Hub"[^>]*href="\/app\/x"|<a [^>]*href="\/app\/x"[^>]*aria-label="Taventra Hub"/,
    );
  });

  it("makes each area one link to its home, with no fly-outs (owner, 11/12/2026)", () => {
    const markup = html();
    expect(markup).not.toContain("aria-haspopup");
    for (const area of areas) {
      const link = linkTo(markup, area.home.href);
      expect(link).not.toBe("");
      const name = areaLink(area).label.replace("&", "&amp;");
      expect(link).toContain(`<span class="sr-only">${name}`);
    }
    // Approvals sits in Operations: its count shows on the area's icon, in words too.
    const operations = areas.find((a) => a.key === "operations")!;
    expect(linkTo(markup, operations.home.href)).toContain('<span class="sr-only"> (13)</span>');
    // The area holding the current page (/rota) is lit and says so.
    const people = areas.find((a) => a.key === "people")!;
    expect(linkTo(markup, people.home.href)).toContain('aria-current="true"');
    expect(linkTo(markup, people.home.href)).toContain("bg-sidebar-active");
  });

  it("links Overview, single pages and the foot directly, each with a name", () => {
    const markup = html();
    const direct = [...model.pinned, ...model.singles, ...model.footer];
    for (const item of direct) {
      expect(markup).toContain(`href="${item.href}"`);
      expect(markup).toContain(`<span class="sr-only">${item.label.replace("&", "&amp;")}`);
    }
    expect(markup).toContain('<span class="sr-only"> (13)</span>');
  });
});
