import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SectionTabList } from "./section-tab-list";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/stock/waste" }));

const tabs = [
  { href: "/app/x/stock", label: "Items", exact: true },
  { href: "/app/x/stock/waste", label: "Waste" },
  { href: "/app/x/stock/order", label: "Order" },
];
const html = renderToStaticMarkup(<SectionTabList tabs={tabs} label="Stock pages" />);
const link = (label: string) => html.match(new RegExp(`<a[^>]*>${label}</a>`))?.[0] ?? "";

describe("SectionTabList", () => {
  it("shows the current section as a navy pill with white text, named as the page (Option A)", () => {
    const current = link("Waste");
    expect(current).toContain('aria-current="page"');
    expect(current).toContain("bg-ink");
    expect(current).toContain("text-ink-foreground");
    expect(current).not.toContain("bg-hero");
    expect(current).toContain("rounded-full");
  });

  it("shows the other sections as plain pills in page order", () => {
    for (const label of ["Items", "Order"]) {
      const other = link(label);
      expect(other).toContain("rounded-full");
      expect(other).not.toContain("bg-ink");
      expect(other).not.toContain("aria-current");
    }
    expect(html.indexOf(">Items<")).toBeLessThan(html.indexOf(">Waste<"));
    expect(html.indexOf(">Waste<")).toBeLessThan(html.indexOf(">Order<"));
  });

  it("leaves room above and below the pills for the whole focus ring (3px outline, 2px offset)", () => {
    expect(html).toMatch(/<ul class="[^"]*py-1\.5/);
  });

  it("keeps a 44px target on phones", () => {
    expect(link("Order")).toContain("h-11");
  });
});

describe("SectionTabList counts (owner, 12/12/2026)", () => {
  it("shows a count pill beside a tab, said in words to screen readers", () => {
    const markup = renderToStaticMarkup(
      <SectionTabList
        tabs={[
          { href: "/app/x/stock", label: "Items", exact: true, count: 3, countLabel: "3 to do" },
          { href: "/app/x/stock/waste", label: "Waste", count: 0 },
        ]}
        label="Stock pages"
      />,
    );
    const items = markup.match(/<a[^>]*href="\/app\/x\/stock"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? "";
    expect(items).toMatch(/<span aria-hidden="true"[^>]*>3<\/span>/);
    expect(items).toContain('<span class="sr-only">, 3 to do</span>');
    const waste =
      markup.match(/<a[^>]*href="\/app\/x\/stock\/waste"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? "";
    expect(waste).not.toContain("aria-hidden");
  });

  it("shows counts in grey, and in soft red only when the tab has something late (Option A)", () => {
    const markup = renderToStaticMarkup(
      <SectionTabList
        tabs={[
          { href: "/app/x/stock", label: "Items", exact: true, count: 3 },
          { href: "/app/x/stock/waste", label: "Waste", count: 2, late: true },
        ]}
        label="Stock pages"
      />,
    );
    const pill = (href: string) =>
      markup.match(
        new RegExp(`href="${href}"[^>]*>[^<]*<span aria-hidden="true" class="([^"]*)"`),
      )?.[1] ?? "";
    expect(pill("/app/x/stock")).toContain("bg-neutral-tint");
    expect(pill("/app/x/stock")).not.toContain("danger");
    expect(pill("/app/x/stock/waste")).toContain("bg-danger-tint");
    expect(pill("/app/x/stock/waste")).toContain("text-danger");
    expect(markup).not.toContain("bg-danger-solid");
  });
});

describe("SectionTabList count text stays inside the scrolling row", () => {
  it("each tab link is a positioned box, so its screen-reader text cannot widen the page", () => {
    expect(link("Items")).toMatch(/class="relative /);
  });
});
