import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  daysBetween,
  describeLimits,
  formatCelsius,
  isInRange,
  parseTemperature,
  weekStart,
} from "./format";

describe("parseTemperature", () => {
  it("reads common ways of typing a temperature", () => {
    expect(parseTemperature("3.5")).toBe(3.5);
    expect(parseTemperature("3,5")).toBe(3.5);
    expect(parseTemperature("-18")).toBe(-18);
    expect(parseTemperature("−18")).toBe(-18);
    expect(parseTemperature(" 63 °C")).toBe(63);
    expect(parseTemperature("4.26")).toBe(4.3);
  });
  it("refuses text and implausible readings", () => {
    expect(parseTemperature("")).toBeNull();
    expect(parseTemperature("cold")).toBeNull();
    expect(parseTemperature("200")).toBeNull();
    expect(parseTemperature("-60")).toBeNull();
    expect(parseTemperature(null)).toBeNull();
  });
});

describe("isInRange", () => {
  it("matches the database rule", () => {
    expect(isInRange(5, null, 5)).toBe(true);
    expect(isInRange(5.1, null, 5)).toBe(false);
    expect(isInRange(62.9, 63, null)).toBe(false);
    expect(isInRange(63, 63, null)).toBe(true);
    expect(isInRange(-1, 0, 5)).toBe(false);
    expect(isInRange(20, null, null)).toBe(true);
  });
});

describe("formatting", () => {
  const words = { range: "{min} to {max}", below: "{max} or below", above: "{min} or above" };
  it("describes limits", () => {
    expect(describeLimits(0, 5, words)).toBe("0°C to 5°C");
    expect(describeLimits(null, -18, words)).toBe("−18°C or below");
    expect(describeLimits(63, null, words)).toBe("63°C or above");
    expect(describeLimits(null, null, words)).toBe("");
  });
  it("formats Celsius", () => {
    expect(formatCelsius(3.5)).toBe("3.5°C");
    expect(formatCelsius("4.0")).toBe("4°C");
    expect(formatCelsius(null)).toBe("");
  });
});

describe("dates", () => {
  it("finds the Monday of a week", () => {
    expect(weekStart("2026-12-03")).toBe("2026-11-30");
    expect(weekStart("2026-11-30")).toBe("2026-11-30");
    expect(weekStart("2026-12-06")).toBe("2026-11-30");
  });
  it("counts days", () => {
    expect(daysBetween("2026-12-01", "2026-12-03")).toBe(2);
    expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2);
  });
});

describe("the words of the limits on the pages", () => {
  it("are read raw: t() without the numbers is an error and shows a key in place of the limit", () => {
    for (const page of ["page", "records/page", "equipment/page"]) {
      const code = readFileSync(`src/app/app/[orgSlug]/food-safety/${page}.tsx`, "utf8");
      expect(code.match(/t\.raw\("limits\.(range|below|above)"\)/g)).toHaveLength(3);
      expect(code).not.toMatch(/[^.]t\("limits\.(range|below|above)"\)/);
    }
  });
});
