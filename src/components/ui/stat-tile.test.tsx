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
    expect(html).toContain("text-[28px]");
    // Board KPI tile: a bold figure under a 13px medium label.
    expect(html).toContain("font-bold");
    expect(html).toMatch(/class="[^"]*text-\[13px\] font-medium[^"]*"[^>]*>On shift/);
    expect(html).toContain("tabular-nums");
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it("has a turquoise hero variant with a period label", () => {
    const html = renderToStaticMarkup(
      <StatTile icon={Users} label="Needs you now" value="4" variant="hero" period="Now" />,
    );
    expect(html).toContain("bg-hero");
    expect(html).toContain("text-hero-foreground");
    expect(html).toContain("rounded-[20px]");
    expect(html).not.toContain("text-white");
    expect(html).toContain("Now");
  });

  it("gives the pill an opaque background on the hero tile", () => {
    const html = renderToStaticMarkup(
      <StatTile
        icon={Users}
        label="Needs you now"
        value="4"
        variant="hero"
        pill={{ text: "Up", tone: "danger" }}
      />,
    );
    expect(html).toMatch(/<span[^>]*bg-surface[^>]*>Up</);
  });

  it("shows a period label on a plain tile", () => {
    const html = renderToStaticMarkup(
      <StatTile icon={Users} label="Covers" value="80" period="Last 7 days" />,
    );
    expect(html).toContain("Last 7 days");
    expect(html).not.toContain("bg-hero");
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
