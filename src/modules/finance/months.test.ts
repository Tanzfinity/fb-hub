import { describe, expect, it } from "vitest";
import { addMonths, formatMonth, monthOptions, parseMonth, periodWords } from "./months";

describe("months", () => {
  it("steps over a year end and names a month in full", () => {
    expect(addMonths("2026-12-01", 1)).toBe("2027-01-01");
    expect(addMonths("2026-01-01", -1)).toBe("2025-12-01");
    expect(addMonths("2026-03-01", -14)).toBe("2025-01-01");
    expect(formatMonth("2026-12-01")).toBe("December 2026");
  });
  it("reads a month from the address, never a silly or future one", () => {
    const today = "2026-12-26";
    expect(parseMonth("2026-11", today)).toBe("2026-11-01");
    expect(parseMonth(undefined, today)).toBe("2026-12-01");
    expect(parseMonth("2027-01", today)).toBe("2026-12-01");
    expect(parseMonth("2027-01", today, 12)).toBe("2027-01-01");
    for (const bad of ["2026-13", "0001-01", "2026-1", "x", ["2026-01"], "1999-12"])
      expect(parseMonth(bad, today)).toBe("2026-12-01");
  });
  it("offers months newest first", () => {
    expect(monthOptions("2026-12-26", 2, 1)).toEqual([
      "2027-01-01",
      "2026-12-01",
      "2026-11-01",
      "2026-10-01",
    ]);
  });
  it("says one month once", () => {
    expect(periodWords("2026-12-01", "2026-12-01")).toEqual({ from: "December 2026", to: null });
    expect(periodWords("2026-12-01", "2027-11-01")).toEqual({
      from: "December 2026",
      to: "November 2027",
    });
  });
});
