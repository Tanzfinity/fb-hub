import { describe, expect, it } from "vitest";
import {
  addDays,
  contractEndDate,
  contractEndInput,
  formatClock,
  formatDate,
  formatDateTime,
  isoToLondonLocal,
  londonLocalToIso,
  londonLocalToIsoKeeping,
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

  it("keeps a time in the hour that happens twice when it is saved unchanged (25/10/2026)", () => {
    const first = "2026-10-25T00:30:42.123+00:00"; // 01:30 before the clocks go back
    const second = "2026-10-25T01:30:42.123+00:00"; // 01:30 after
    expect(isoToLondonLocal(first)).toBe("2026-10-25T01:30");
    expect(londonLocalToIsoKeeping("2026-10-25T01:30", first)).toBe(first);
    expect(londonLocalToIsoKeeping("2026-10-25T01:30", second)).toBe(second);
    // Changed, or nothing to compare with: read as before.
    expect(londonLocalToIsoKeeping("2026-10-25T03:00", first)).toBe("2026-10-25T03:00:00.000Z");
    expect(londonLocalToIsoKeeping("2026-10-25T01:30", null)).toBe("2026-10-25T01:30:00.000Z");
    expect(londonLocalToIsoKeeping("", first)).toBeNull();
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

describe("contractEndDate", () => {
  it("shows the last included UK day for an exclusive end (BST)", () => {
    // valid_to = 00:00 London on 30/03/2027 (BST) = 23:00 UTC on 29/03
    expect(contractEndDate("2027-03-29T23:00:00+00:00")).toBe("29/03/2027");
  });
  it("shows the last included UK day in winter", () => {
    expect(contractEndDate("2027-01-01T00:00:00+00:00")).toBe("31/12/2026");
  });
  it("returns an empty string for an open-ended grant", () => {
    expect(contractEndDate(null)).toBe("");
  });
});

describe("contractEndInput", () => {
  it("gives the last included day as YYYY-MM-DD", () => {
    expect(contractEndInput("2027-03-29T23:00:00+00:00")).toBe("2027-03-29");
  });
});

describe("formatLongDate", () => {
  it("names the London day in words", async () => {
    const { formatLongDate } = await import("./time");
    expect(formatLongDate(new Date("2026-12-07T10:00:00Z"))).toBe("Monday 7 December");
    // 23:30 UTC on 30 June is already 1 July in London (BST).
    expect(formatLongDate(new Date("2026-06-30T23:30:00Z"))).toBe("Wednesday 1 July");
  });
});
