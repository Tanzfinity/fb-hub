import { describe, expect, it } from "vitest";
import {
  defaultSicknessPeriod,
  groupByMonth,
  toSicknessRows,
  totalSickness,
} from "./sickness-cost";

const raw = [
  {
    month_start: "2026-06-01",
    location_id: "a",
    people: 1,
    sick_days: 4,
    ssp_days: 4,
    ssp_pence: "9860",
    ssp_unknown: 0,
    covered_shifts: 2,
    cover_minutes: 900,
    cover_pence: "9000",
    cover_uncosted: 1,
    uncovered_shifts: 1,
  },
  {
    month_start: "2026-06-01",
    location_id: null,
    people: 2,
    sick_days: 2,
    ssp_days: 1,
    ssp_pence: 2465,
    ssp_unknown: 1,
    covered_shifts: 0,
    cover_minutes: 0,
    cover_pence: 0,
    cover_uncosted: 0,
    uncovered_shifts: 0,
  },
  {
    month_start: "2026-07-01",
    location_id: "a",
    people: 1,
    sick_days: 2,
    ssp_days: 2,
    ssp_pence: 4930,
    ssp_unknown: 0,
    covered_shifts: 0,
    cover_minutes: 0,
    cover_pence: 0,
    cover_uncosted: 0,
    uncovered_shifts: 0,
  },
];

describe("toSicknessRows", () => {
  it("turns bigint strings into numbers and keeps a missing site as null", () => {
    const rows = toSicknessRows(raw);
    expect(rows[0]).toMatchObject({
      month: "2026-06-01",
      locationId: "a",
      sspPence: 9860,
      coverPence: 9000,
    });
    expect(rows[1]?.locationId).toBeNull();
  });

  it("returns nothing for no data", () => {
    expect(toSicknessRows(null)).toEqual([]);
  });
});

describe("totalSickness", () => {
  it("adds every figure, and the total cost is SSP plus cover", () => {
    const t = totalSickness(toSicknessRows(raw));
    expect(t).toEqual({
      sickDays: 8,
      sspDays: 7,
      sspPence: 17255,
      sspUnknown: 1,
      coveredShifts: 2,
      coverMinutes: 900,
      coverPence: 9000,
      coverUncosted: 1,
      uncoveredShifts: 1,
      totalPence: 26255,
    });
  });

  it("is all zero with no rows", () => {
    expect(totalSickness([]).totalPence).toBe(0);
  });
});

describe("groupByMonth", () => {
  it("keeps months in order with their sites", () => {
    const g = groupByMonth(toSicknessRows(raw));
    expect(g.map((m) => m.month)).toEqual(["2026-06-01", "2026-07-01"]);
    expect(g[0]?.rows).toHaveLength(2);
    expect(g[0]?.total.totalPence).toBe(9860 + 9000 + 2465);
  });
});

describe("defaultSicknessPeriod", () => {
  it("covers the last six months to today", () => {
    expect(defaultSicknessPeriod("2026-12-18")).toEqual({ from: "2026-07-01", to: "2026-12-18" });
  });

  it("crosses the year end", () => {
    expect(defaultSicknessPeriod("2026-03-05")).toEqual({ from: "2025-10-01", to: "2026-03-05" });
  });
});
