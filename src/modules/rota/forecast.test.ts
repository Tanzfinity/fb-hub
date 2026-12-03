import { describe, expect, it } from "vitest";
import { suggestedHours, variance } from "./forecast";

describe("forecast", () => {
  it("suggests hours from covers, to the half hour", () => {
    expect(suggestedHours(140, 4)).toBe(35);
    expect(suggestedHours(101, 4)).toBe(25.5);
    expect(suggestedHours(null, 4)).toBeNull();
    expect(suggestedHours(100, null)).toBeNull();
  });
  it("works out budget variance", () => {
    expect(variance(130, 120)).toBe(10);
    expect(variance(110.25, 120)).toBe(-9.75);
    expect(variance(10, null)).toBeNull();
  });
});
