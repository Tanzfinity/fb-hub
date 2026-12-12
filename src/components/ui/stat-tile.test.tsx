import { renderToStaticMarkup } from "react-dom/server";
import { Users } from "lucide-react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { StatTile, StatTileRow } from "./stat-tile";

function render(ui: ReactElement) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

/** The text inside the value slot (the element carrying data-slot="stat-value"). */
function valueSlot(html: string) {
  const m = html.match(/<span[^>]*data-slot="stat-value"[^>]*>(.*?)<\/span>/);
  return m ? m[1] : null;
}

describe("StatTile", () => {
  it("renders label, value, pill and footnote", () => {
    const html = render(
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

  it("draws the hero variant as a plain tile with a dark figure (Option A, owner 12/12/2026)", () => {
    const html = render(
      <StatTile icon={Users} label="Needs you now" value="4" variant="hero" period="Now" />,
    );
    expect(html).not.toContain("bg-hero");
    expect(html).not.toContain("text-hero-foreground");
    expect(html).toContain("bg-neutral-tint");
    expect(valueSlot(html)).toBe("4");
    expect(html).toMatch(/data-slot="stat-value" class="[^"]*text-foreground/);
    expect(html).toContain("Now");
  });

  it("shows the pill on the hero tile as on any other (Option A)", () => {
    const html = render(
      <StatTile
        icon={Users}
        label="Needs you now"
        value="4"
        variant="hero"
        pill={{ text: "Up", tone: "danger" }}
      />,
    );
    expect(html).toMatch(/<span[^>]*bg-danger-tint[^>]*>Up</);
  });

  it("shows a period label on a plain tile", () => {
    const html = render(<StatTile icon={Users} label="Covers" value="80" period="Last 7 days" />);
    expect(html).toContain("Last 7 days");
    expect(html).not.toContain("bg-hero");
  });

  it("omits the pill and footnote when not given", () => {
    const html = render(<StatTile icon={Users} label="A" value="1" />);
    expect(html).not.toContain("rounded-full border");
  });
});

describe("StatTile missing-data states", () => {
  it('shows "Not connected" and no digit when unavailable is notConnected', () => {
    const html = render(
      <StatTile icon={Users} label="Covers" value={12} unavailable="notConnected" />,
    );
    const slot = valueSlot(html);
    expect(slot).toBe("Not connected");
    expect(slot).not.toMatch(/\d/);
  });

  it('shows "Unavailable" when unavailable is unavailable', () => {
    const html = render(
      <StatTile icon={Users} label="Covers" value={12} unavailable="unavailable" />,
    );
    expect(valueSlot(html)).toBe("Unavailable");
  });

  it('null value shows "No data", not 0', () => {
    const html = render(<StatTile icon={Users} label="Covers" value={null} />);
    expect(valueSlot(html)).toBe("No data");
    expect(valueSlot(html)).not.toContain("0");
  });

  it("explicit noData shows No data", () => {
    const html = render(<StatTile icon={Users} label="Covers" value={5} unavailable="noData" />);
    expect(valueSlot(html)).toBe("No data");
  });

  it("a real 0 is still shown as 0", () => {
    const html = render(<StatTile icon={Users} label="Covers" value={0} />);
    expect(valueSlot(html)).toBe("0");
    expect(html).not.toContain("No data");
  });

  it("hides the pill when unavailable", () => {
    const html = render(
      <StatTile
        icon={Users}
        label="Covers"
        value={null}
        unavailable="notConnected"
        pill={{ text: "Up", tone: "success" }}
      />,
    );
    expect(html).not.toContain(">Up<");
  });

  it("still shows period and footnote when unavailable", () => {
    const html = render(
      <StatTile icon={Users} label="Covers" value={null} period="Today" footnote="from PMS" />,
    );
    expect(html).toContain("Today");
    expect(html).toContain("from PMS");
  });

  it("shows a set-up link only when unavailableHref is given", () => {
    const without = render(
      <StatTile icon={Users} label="A" value={null} unavailable="notConnected" />,
    );
    expect(without).not.toContain("Set up");
    const withHref = render(
      <StatTile
        icon={Users}
        label="A"
        value={null}
        unavailable="notConnected"
        unavailableHref="/app/x/settings"
      />,
    );
    expect(withHref).toMatch(/<a[^>]*href="\/app\/x\/settings"[^>]*>Set up<\/a>/);
    expect(withHref).toContain("min-h-11");
    expect(withHref).toContain("text-accent-text");
  });

  it("does not show the set-up link on a tile with a real figure", () => {
    const html = render(<StatTile icon={Users} label="A" value={3} unavailableHref="/x" />);
    expect(html).not.toContain("Set up");
  });

  it("the hero tile with notConnected has no digit in the value slot and an underlined link", () => {
    const html = render(
      <StatTile
        icon={Users}
        label="Needs you now"
        value={4}
        variant="hero"
        unavailable="notConnected"
        unavailableHref="/x"
      />,
    );
    expect(valueSlot(html)).toBe("Not connected");
    expect(html).toContain("underline");
    expect(html).not.toContain("text-hero-foreground");
  });
});

describe("StatTileRow", () => {
  it("lays tiles out with dividers", () => {
    const html = render(
      <StatTileRow>
        <StatTile icon={Users} label="A" value="1" />
      </StatTileRow>,
    );
    expect(html).toContain("grid");
    expect(html).toContain("divide-y");
    expect(html).toContain("sm:divide-x");
  });
});
