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
  it("shows the current section as a bold word with a line under it, named as the page", () => {
    const current = link("Waste");
    expect(current).toContain('aria-current="page"');
    expect(current).toContain("font-bold");
    expect(current).toContain("shadow-[inset_0_-3px_var(--accent-text)]");
    expect(current).not.toMatch(/bg-|<svg/);
  });

  it("shows the other sections as plain words in page order", () => {
    for (const label of ["Items", "Order"]) {
      const other = link(label);
      expect(other).not.toContain("shadow-");
      expect(other).not.toContain("aria-current");
    }
    expect(html.indexOf(">Items<")).toBeLessThan(html.indexOf(">Waste<"));
    expect(html.indexOf(">Waste<")).toBeLessThan(html.indexOf(">Order<"));
  });

  it("keeps the focus ring inside the row, which clips what sticks out", () => {
    expect(link("Order")).toContain("focus-visible:outline-offset-[-3px]");
  });

  it("goes on to a second line from 768 px instead of being cut off", () => {
    expect(html).toMatch(/<ul class="[^"]*md:w-full md:flex-wrap/);
  });

  it("keeps a 44px target on phones", () => {
    expect(link("Order")).toContain("h-[46px]");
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
