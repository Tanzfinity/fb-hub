import { describe, expect, it } from "vitest";
import { chartScale, niceMax, percentTicks, ticks } from "./scale";

describe("chart scale", () => {
  it("rounds a maximum up to 1, 2, 2.5 or 5 × 10ⁿ", () => {
    expect(niceMax(203)).toBe(250);
    expect(niceMax(140)).toBe(200);
    expect(niceMax(48)).toBe(50);
    expect(niceMax(100)).toBe(100);
    expect(niceMax(0.3)).toBe(0.5);
    expect(niceMax(0)).toBe(1);
  });

  it("spreads ticks evenly from 0", () => {
    expect(ticks(240)).toEqual([0, 60, 120, 180, 240]);
    expect(ticks(250, 5)).toEqual([0, 50, 100, 150, 200, 250]);
    expect(percentTicks).toEqual([0, 25, 50, 75, 100]);
  });

  it("picks whole-number steps for counts", () => {
    expect(chartScale(203)).toEqual({ max: 250, ticks: [0, 50, 100, 150, 200, 250] });
    expect(chartScale(140)).toEqual({ max: 200, ticks: [0, 50, 100, 150, 200] });
    expect(chartScale(3)).toEqual({ max: 5, ticks: [0, 1, 2, 3, 4, 5] });
    expect(chartScale(0)).toEqual({ max: 5, ticks: [0, 1, 2, 3, 4, 5] });
  });
});
