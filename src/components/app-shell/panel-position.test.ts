import { describe, expect, it } from "vitest";
import { placePanel } from "./panel-position";

// A row 1376 px wide starting 32 px in (1440 px viewport, 32 px gutters), cards 160 px wide.
const container = { left: 32, right: 1408, top: 100 };
const card = (left: number, width = 160) => ({ left, right: left + width, bottom: 200 });

describe("placePanel", () => {
  it("opens under the pressed card, left edges aligned, just below it", () => {
    expect(
      placePanel({ trigger: card(32), container, panelWidth: 736, viewportWidth: 1440 }),
    ).toEqual({ left: 0, top: 108 });
    expect(
      placePanel({ trigger: card(400), container, panelWidth: 736, viewportWidth: 1440 }),
    ).toEqual({ left: 368, top: 108 });
  });

  it("aligns its right edge with the card when it would run past the row", () => {
    // Card at 1000–1160: left-aligned the panel would end at 1736 (> 1408).
    expect(
      placePanel({ trigger: card(1000), container, panelWidth: 736, viewportWidth: 1440 }).left,
    ).toBe(1160 - 736 - 32);
  });

  it("is clamped to the row when neither edge of the card fits", () => {
    const narrow = { left: 16, right: 600, top: 0 };
    // Card 300–460; left-aligned ends at 800 (> 600), right-aligned starts at -40 (< 16).
    expect(
      placePanel({
        trigger: { left: 300, right: 460, bottom: 50 },
        container: narrow,
        panelWidth: 500,
        viewportWidth: 616,
      }).left,
    ).toBe(600 - 500 - 16);
  });

  it("never runs past the viewport even if the row is wider", () => {
    const wide = { left: 0, right: 2000, top: 0 };
    const { left } = placePanel({
      trigger: { left: 900, right: 1000, bottom: 10 },
      container: wide,
      panelWidth: 400,
      viewportWidth: 1024,
    });
    expect(left + 400).toBeLessThanOrEqual(1024);
    expect(left).toBe(1000 - 400);
  });

  it("starts at the row's left edge when the panel is as wide as the row", () => {
    expect(
      placePanel({ trigger: card(700), container, panelWidth: 1376, viewportWidth: 1440 }).left,
    ).toBe(0);
  });
});
