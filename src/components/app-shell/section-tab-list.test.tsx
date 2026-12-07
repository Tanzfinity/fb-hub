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
  it("shows the current section as a turquoise pill with dark ink, named as the page", () => {
    const current = link("Waste");
    expect(current).toContain('aria-current="page"');
    expect(current).toContain("bg-hero");
    expect(current).toContain("text-hero-foreground");
    expect(current).toContain("rounded-full");
  });

  it("shows the other sections as plain pills in page order", () => {
    for (const label of ["Items", "Order"]) {
      const other = link(label);
      expect(other).toContain("rounded-full");
      expect(other).not.toContain("bg-hero");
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
