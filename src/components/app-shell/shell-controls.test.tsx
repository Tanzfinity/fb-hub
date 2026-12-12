import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PropertyName, PropertySelect } from "./shell-controls";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/rota" }));
vi.mock("@/core/property-actions", () => ({ setCurrentProperty: vi.fn() }));

const LONG = "The Very Long Named Riverside Hotel, Brasserie and Rooftop B"; // 60 characters

describe("long property names", () => {
  it("truncate in the picker, with the full name as a title", () => {
    expect(LONG).toHaveLength(60);
    const markup = renderToStaticMarkup(
      <PropertySelect
        orgSlug="x"
        current="b"
        properties={[
          { id: "a", name: "Annexe" },
          { id: "b", name: LONG },
        ]}
        label="Property"
        allLabel="All properties"
        allInitials="AP"
        scopeAll={false}
        overviewHref="/app/x"
      />,
    );
    const select = markup.match(/<select[^>]*>/)?.[0] ?? "";
    // The pill around the picker is clear glass (owner, 12/12/2026).
    expect(markup).toMatch(/<div class="[^"]*glass-button[^"]*rounded-full/);
    expect(select).toContain(`title="${LONG}"`);
    expect(select).toContain("truncate");
    expect(select).toContain("min-w-0");
  });

  it("truncate when there is one property, with the full name as a title", () => {
    const markup = renderToStaticMarkup(<PropertyName name={LONG} />);
    expect(markup).toMatch(
      new RegExp(`<span class="[^"]*truncate[^"]*" title="${LONG}">${LONG}</span>`),
    );
  });
});

describe("on the navy phone header", () => {
  it("the property name is light text, not muted grey", () => {
    const markup = renderToStaticMarkup(<PropertyName name="Oakmere House" tone="navy" />);
    expect(markup).toContain("text-sidebar-foreground");
    expect(markup).not.toContain("text-muted-foreground");
  });

  it("the picker is light text on a translucent pill, with readable options", () => {
    const markup = renderToStaticMarkup(
      <PropertySelect
        orgSlug="x"
        current="a"
        properties={[
          { id: "a", name: "Annexe" },
          { id: "b", name: "Main" },
        ]}
        label="Property"
        allLabel="All properties"
        allInitials="AP"
        scopeAll={false}
        overviewHref="/app/x"
        tone="navy"
      />,
    );
    const select = markup.match(/<select[^>]*>/)?.[0] ?? "";
    expect(select).toContain("text-sidebar-foreground");
    // Native options open on a light list: they keep the page's text colour.
    expect(select).toContain("[&amp;_option]:text-foreground");
    expect(markup).not.toContain("text-muted-foreground");
  });
});
