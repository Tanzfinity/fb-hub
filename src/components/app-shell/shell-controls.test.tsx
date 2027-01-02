import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PropertyName, PropertySelect } from "./shell-controls";

vi.mock("@/components/forms/use-keep", () => ({
  useKeep: () => (call: () => unknown) => call(),
}));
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

describe("in the header (plain)", () => {
  it("the one property is its name, without a pin", () => {
    const markup = renderToStaticMarkup(<PropertyName name="Oakmere House" tone="plain" />);
    expect(markup).toContain("Oakmere House");
    expect(markup).not.toContain("<svg");
  });

  it("the picker is a plain word, 44 px high (the owner's picture)", () => {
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
        tone="plain"
      />,
    );
    expect(markup).toMatch(/<div class="[^"]*h-11/);
    expect(markup).not.toMatch(/border-input|<svg/);
    expect(markup).not.toContain("glass-button");
    expect(markup).not.toContain(">A<");
  });
});
