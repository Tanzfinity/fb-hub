import { describe, expect, it } from "vitest";
import { parsePeriod, percent, periodRange, toCsv } from "./report";

describe("reports helpers", () => {
  it("accepts only the offered periods", () => {
    expect(parsePeriod("30")).toBe(30);
    expect(parsePeriod("5")).toBe(7);
    expect(parsePeriod(undefined)).toBe(7);
  });
  it("counts today as the last day of the period", () => {
    expect(periodRange(7, "2026-12-02")).toEqual({ from: "2026-11-26", to: "2026-12-02" });
  });
  it("only gives a percentage when there is something to measure", () => {
    expect(percent(3, 4)).toBe(75);
    expect(percent(0, 0)).toBeNull();
  });
  it("writes safe CSV", () => {
    expect(
      toCsv([
        ["a", 'say "hi"', "x,y"],
        [1, null, "=SUM(A1)"],
      ]),
    ).toBe('a,"say ""hi""","x,y"\r\n1,,\'=SUM(A1)');
  });
});
