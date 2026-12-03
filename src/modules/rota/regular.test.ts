import { describe, expect, it } from "vitest";
import { inWeek, regularForWeek, type RegularShift } from "./regular";

const base: RegularShift = {
  id: "r1",
  membershipId: "m1",
  departmentId: null,
  weekday: 2,
  start: "09:00",
  end: "17:00",
  breakMinutes: 30,
  roleLabel: null,
  everyWeeks: 1,
  anchorWeek: "2026-12-07",
  startsOn: "2026-12-01",
  endsOn: null,
};

describe("regular schedules", () => {
  it("every other week counts from the anchor week, forwards and backwards", () => {
    const r = { ...base, everyWeeks: 2 as const };
    expect(inWeek(r, "2026-12-07")).toBe(true);
    expect(inWeek(r, "2026-12-14")).toBe(false);
    expect(inWeek(r, "2026-12-21")).toBe(true);
    expect(inWeek(r, "2026-11-30")).toBe(false);
    expect(inWeek(r, "2026-11-23")).toBe(true);
  });

  it("puts each shift on its weekday and respects the start and end dates", () => {
    const rows = [
      base,
      { ...base, id: "r2", weekday: 7, start: "18:00", end: "02:00" },
      { ...base, id: "r3", weekday: 1, endsOn: "2026-12-06" },
      { ...base, id: "r4", weekday: 3, startsOn: "2026-12-10" },
    ];
    expect(regularForWeek(rows, "2026-12-07").map((x) => [x.id, x.date])).toEqual([
      ["r1", "2026-12-08"],
      ["r2", "2026-12-13"],
    ]);
  });
});
