import { describe, expect, it } from "vitest";
import { formatPence, poundsToPence } from "./money";

describe("money", () => {
  it("formats pence as pounds", () => {
    expect(formatPence(1234)).toBe("£12.34");
    expect(formatPence(3000000)).toBe("£30,000.00");
  });
  it("parses typed amounts into pence", () => {
    expect(poundsToPence("12.5")).toBe(1250);
    expect(poundsToPence("£12.50")).toBe(1250);
    expect(poundsToPence("30,000")).toBe(3000000);
    expect(poundsToPence("0")).toBeNull();
    expect(poundsToPence("12.345")).toBeNull();
    expect(poundsToPence("-3")).toBeNull();
    expect(poundsToPence("abc")).toBeNull();
  });
});
