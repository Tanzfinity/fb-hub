import { describe, expect, it } from "vitest";
import {
  addDays,
  formatClock,
  formatDate,
  formatDateTime,
  isoToLondonLocal,
  londonLocalToIso,
  londonToday,
  zoneOffsetMinutes,
} from "./time";

describe("London time helpers", () => {
  it("knows GMT and BST offsets", () => {
    expect(zoneOffsetMinutes(new Date("2026-01-15T12:00:00Z"))).toBe(0);
    expect(zoneOffsetMinutes(new Date("2026-07-15T12:00:00Z"))).toBe(60);
  });

  it("converts London wall-clock times to UTC across the clock changes", () => {
    expect(londonLocalToIso("2026-01-15T09:30")).toBe("2026-01-15T09:30:00.000Z");
    expect(londonLocalToIso("2026-07-15T09:30")).toBe("2026-07-15T08:30:00.000Z");
  });

  it("round-trips through datetime-local values", () => {
    expect(isoToLondonLocal("2026-07-15T08:30:00.000Z")).toBe("2026-07-15T09:30");
    expect(isoToLondonLocal(londonLocalToIso("2026-12-01T23:45"))).toBe("2026-12-01T23:45");
  });

  it("rejects malformed input", () => {
    expect(londonLocalToIso("tomorrow")).toBeNull();
    expect(londonLocalToIso("")).toBeNull();
  });

  it("uses London's date, not UTC's, just after midnight in summer", () => {
    expect(londonToday(new Date("2026-07-15T23:30:00Z"))).toBe("2026-07-16");
  });

  it("formats dates the British way", () => {
    expect(formatDate("2026-12-01")).toBe("01/12/2026");
    expect(formatDateTime("2026-07-15T08:30:00.000Z")).toBe("15/07/2026, 09:30");
  });
});

describe("addDays", () => {
  it("crosses months, years and the clocks changing", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
    expect(addDays("2026-12-02", -1)).toBe("2026-12-01");
  });
});

describe("formatClock", () => {
  it("gives the London clock time of a timestamp", () => {
    expect(formatClock("2026-12-04T17:30:00Z")).toBe("17:30"); // GMT
    expect(formatClock("2026-07-01T08:05:00Z")).toBe("09:05"); // BST
    expect(formatClock("2026-12-04T17:30:00+00:00")).toBe("17:30");
  });
  it("is empty for missing or invalid values", () => {
    expect(formatClock(null)).toBe("");
    expect(formatClock("not a date")).toBe("");
  });
});
