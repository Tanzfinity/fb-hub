import { describe, expect, it } from "vitest";
import {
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
