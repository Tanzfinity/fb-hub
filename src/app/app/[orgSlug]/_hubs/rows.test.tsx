import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HubRows } from "./rows";

const items = Array.from({ length: 5 }, (_, n) => ({ id: String(n), main: `Row ${n}` }));

describe("HubRows (landing-style summary)", () => {
  it("shows at most 3 rows", () => {
    const html = renderToStaticMarkup(<HubRows items={items} empty="None" />);
    expect(html.match(/<li/g)).toHaveLength(3);
    expect(html).not.toContain("Row 3");
  });

  it("hides the third row on phones", () => {
    const html = renderToStaticMarkup(<HubRows items={items} empty="None" />);
    const lis = html.match(/<li[^>]*>/g) ?? [];
    expect(lis[1]).not.toContain("max-sm:hidden");
    expect(lis[2]).toContain("max-sm:hidden");
  });

  it("says so when there is nothing", () => {
    expect(renderToStaticMarkup(<HubRows items={[]} empty="None" />)).toContain("None");
  });
});
