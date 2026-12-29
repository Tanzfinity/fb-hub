import { describe, expect, it } from "vitest";
import { turnover } from "./turnover";

describe("turnover", () => {
  it("divides the leavers by the average of the first and the last day", () => {
    expect(turnover({ start: 20, end: 24, leavers: 3 })).toEqual({ average: 22, rate: 13.6 });
    expect(turnover({ start: 10, end: 10, leavers: 0 })).toEqual({ average: 10, rate: 0 });
  });
  it("gives no rate under 5 people", () => {
    expect(turnover({ start: 4, end: 5, leavers: 1 })).toEqual({ average: 4.5, rate: null });
    expect(turnover({ start: 5, end: 5, leavers: 1 }).rate).toBe(20);
    expect(turnover({ start: 0, end: 0, leavers: 0 }).rate).toBeNull();
  });
});
