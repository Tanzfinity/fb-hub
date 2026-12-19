import { describe, expect, it } from "vitest";
import { change, labourPercent } from "./compare";

describe("labour percentage", () => {
  it("is labour cost over takings to one decimal place", () => {
    expect(labourPercent(30000, 100000)).toBe(30);
    expect(labourPercent(1234, 10000)).toBe(12.3);
  });
  it("is unknown without takings or without labour cost", () => {
    expect(labourPercent(30000, 0)).toBeNull();
    expect(labourPercent(null, 100000)).toBeNull();
    expect(labourPercent(30000, null)).toBeNull();
  });
});

describe("change against an earlier period (lower is better)", () => {
  it("is a percentage for money and counts", () => {
    expect(change(110, 100, "percent")).toEqual({ value: 10, direction: "worse" });
    expect(change(80, 100, "percent")).toEqual({ value: -20, direction: "better" });
  });
  it("is percentage points for labour %", () => {
    expect(change(28.5, 30, "points")).toEqual({ value: -1.5, direction: "better" });
  });
  it("has no percentage when the earlier figure was zero", () => {
    expect(change(5, 0, "percent")).toEqual({ value: null, direction: "worse" });
    expect(change(0, 0, "percent")).toEqual({ value: 0, direction: "same" });
  });
  it("is unknown when either figure is unknown", () => {
    expect(change(null, 100, "percent")).toEqual({ value: null, direction: null });
    expect(change(100, null, "points")).toEqual({ value: null, direction: null });
  });
});
