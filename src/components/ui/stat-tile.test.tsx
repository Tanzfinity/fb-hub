import { renderToStaticMarkup } from "react-dom/server";
import { Users } from "lucide-react";
import { describe, expect, it } from "vitest";
import { StatTile, StatTileRow } from "./stat-tile";

describe("StatTile", () => {
  it("renders label, value, pill and footnote", () => {
    const html = renderToStaticMarkup(
      <StatTile
        icon={Users}
        label="On shift"
        qualifier="today"
        value="12"
        pill={{ text: "Up", tone: "success" }}
        footnote="of 20 staff"
      />,
    );
    expect(html).toContain("On shift");
    expect(html).toContain("today");
    expect(html).toContain("12");
    expect(html).toContain("Up");
    expect(html).toContain("of 20 staff");
    expect(html).toContain("text-[26px]");
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it("omits the pill and footnote when not given", () => {
    const html = renderToStaticMarkup(<StatTile icon={Users} label="A" value="1" />);
    expect(html).not.toContain("rounded-full border");
  });
});

describe("StatTileRow", () => {
  it("lays tiles out with dividers", () => {
    const html = renderToStaticMarkup(
      <StatTileRow>
        <StatTile icon={Users} label="A" value="1" />
      </StatTileRow>,
    );
    expect(html).toContain("grid");
    expect(html).toContain("divide-y");
    expect(html).toContain("sm:divide-x");
  });
});
