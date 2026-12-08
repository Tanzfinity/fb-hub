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
