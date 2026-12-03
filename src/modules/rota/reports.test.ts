import { describe, expect, it } from "vitest";
import { attendancePatterns, expiringCertificates, overtimeWeeks } from "./reports";

describe("attendancePatterns", () => {
  it("only flags repeated patterns", () => {
    expect(attendancePatterns({ shifts: 10, late_count: 2, no_shows: 1, early_count: 0 })).toEqual(
      [],
    );
    expect(attendancePatterns({ shifts: 10, late_count: 3, no_shows: 2, early_count: 3 })).toEqual([
      "late",
      "no_show",
      "early",
    ]);
  });
});

describe("overtimeWeeks", () => {
  it("lists weeks over contracted hours, largest first, ignoring people without contracts", () => {
    const rows = overtimeWeeks([
      {
        membership_id: "a",
        full_name: "A",
        week_start: "2026-11-02",
        worked_minutes: 2400,
        contracted_hours: 40,
      },
      {
        membership_id: "a",
        full_name: "A",
        week_start: "2026-11-09",
        worked_minutes: 2460,
        contracted_hours: 40,
      },
      {
        membership_id: "b",
        full_name: "B",
        week_start: "2026-11-09",
        worked_minutes: 1500,
        contracted_hours: 20,
      },
      {
        membership_id: "c",
        full_name: "C",
        week_start: "2026-11-09",
        worked_minutes: 3000,
        contracted_hours: null,
      },
    ]);
    expect(rows.map((r) => [r.membershipId, r.overMinutes])).toEqual([
      ["b", 300],
      ["a", 60],
    ]);
  });
});

describe("expiringCertificates", () => {
  it("returns expired and soon-to-expire certificates in date order", () => {
    const out = expiringCertificates(
      [
        { id: "1", expires_on: "2027-03-01" },
        { id: "2", expires_on: "2026-12-20" },
        { id: "3", expires_on: "2026-11-01" },
        { id: "4", expires_on: null },
      ],
      "2026-12-03",
      "2027-01-02",
    );
    expect(out.map((c) => [c.id, c.expired])).toEqual([
      ["3", true],
      ["2", false],
    ]);
  });
});
