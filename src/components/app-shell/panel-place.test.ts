import { describe, expect, it } from "vitest";
import { placePanel } from "./panel-place";

const place = (top: number, height: number, bar = 588, header = 64) =>
  placePanel({ from: header, to: bar, anchorTop: top, anchorBottom: top + 44, height });

describe("placePanel", () => {
  it("opens downwards when the whole list fits, ending 8 px above the bar", () => {
    expect(place(80, 300)).toEqual({ up: false, max: 588 - 124 - 16 });
  });
  it("opens upwards when the list would end behind the bar and there is more room above", () => {
    expect(place(524, 430)).toEqual({ up: true, max: 524 - 64 - 16 });
  });
  it("stays below, scrolling inside, when there is more room there", () => {
    expect(place(120, 600)).toEqual({ up: false, max: 588 - 164 - 16 });
  });
  it("never asks for a height below nothing", () => {
    expect(place(60, 400, 90).max).toBe(0);
  });
});
