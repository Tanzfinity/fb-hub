import { describe, expect, it } from "vitest";
import { workedHours, workingDate, workingTimeWarnings, type WtShift } from "./working-time";
import { mondayOf, parseWeek, shiftTimes, weekBounds } from "./week";

// Week of Monday 07/12/2026 (GMT, so London time = UTC).
const week = { weekStartIso: "2026-12-07T00:00:00Z", weekEndIso: "2026-12-14T00:00:00Z" };
let n = 0;
const shift = (
  day: number,
  from: string,
  to: string,
  breakMinutes = 30,
  person = "p1",
): WtShift => {
  const d = `2026-12-${String(7 + day).padStart(2, "0")}`;
  const end =
    to < from ? `2026-12-${String(8 + day).padStart(2, "0")}T${to}:00Z` : `${d}T${to}:00Z`;
  return {
    id: `s${n++}`,
    membershipId: person,
    startsAt: `${d}T${from}:00Z`,
    endsAt: end,
    breakMinutes,
  };
};
const run = (shifts: WtShift[], extra: Partial<Parameters<typeof workingTimeWarnings>[0]> = {}) =>
  workingTimeWarnings({
    ...week,
    shifts,
    optedOut: new Set(),
    leave: [],
    unavailable: [],
    ...extra,
  });
const kinds = (w: ReturnType<typeof run>) => w.map((x) => x.kind).sort();

describe("Working Time checks", () => {
  it("raises nothing for a normal five-day week", () => {
    expect(run([0, 1, 2, 3, 4].map((d) => shift(d, "09:00", "17:00")))).toEqual([]);
  });
  it("flags less than 11 hours between shifts", () => {
    const w = run([shift(0, "15:00", "23:00"), shift(1, "07:00", "15:00")]);
    expect(w).toContainEqual(expect.objectContaining({ kind: "rest_between", value: 8 }));
  });
  it("split shift gap is not a rest breach", () => {
    expect(run([shift(1, "11:00", "15:00", 0), shift(1, "18:00", "22:00", 0)])).toEqual([]);
  });
  it("split shift then early start next day is a breach", () => {
    const next = shift(2, "07:00", "15:00");
    const w = run([shift(1, "11:00", "15:00", 0), shift(1, "18:00", "22:00", 0), next]);
    expect(w.filter((x) => x.kind === "rest_between")).toEqual([
      expect.objectContaining({ shiftId: next.id, value: 9 }),
    ]);
  });
  it("overnight shift then next day", () => {
    const next = shift(2, "10:00", "18:00");
    const w = run([shift(1, "22:00", "02:00", 0), next]);
    expect(w.filter((x) => x.kind === "rest_between")).toEqual([
      expect.objectContaining({ shiftId: next.id, value: 8 }),
    ]);
  });
  it("workingDate is the London date a shift starts", () => {
    expect(workingDate("2026-07-01T23:30:00Z")).toBe("2026-07-02");
    expect(workingDate("2026-12-15T23:30:00Z")).toBe("2026-12-15");
  });
  it("flags a missing 20-minute break on a shift over 6 hours", () => {
    expect(kinds(run([shift(0, "09:00", "16:00", 0)]))).toEqual(["break"]);
    expect(run([shift(0, "09:00", "15:00", 0)])).toEqual([]); // exactly 6 hours
  });
  it("flags a week without an uninterrupted 24 hours off", () => {
    const shifts = [0, 1, 2, 3, 4, 5, 6].map((d) => shift(d, "08:00", "20:00", 30));
    expect(kinds(run(shifts))).toContain("weekly_rest");
  });
  it("flags over 48 hours in the week unless the person has opted out", () => {
    const shifts = [0, 1, 2, 3, 4, 5].map((d) => shift(d, "08:00", "18:00", 30)); // 57 h
    expect(kinds(run(shifts))).toContain("over_48_week");
    expect(kinds(run(shifts, { optedOut: new Set(["p1"]) }))).not.toContain("over_48_week");
  });
  it("flags shifts on approved leave or when someone is unavailable", () => {
    const s = shift(2, "09:00", "17:00");
    expect(
      kinds(
        run([s], { leave: [{ membershipId: "p1", startsOn: "2026-12-09", endsOn: "2026-12-10" }] }),
      ),
    ).toEqual(["on_leave"]);
    expect(
      kinds(
        run([s], {
          unavailable: [{ membershipId: "p1", weekday: 3, startTime: null, endTime: null }],
        }),
      ),
    ).toEqual(["unavailable"]);
    expect(
      run([s], {
        unavailable: [{ membershipId: "p1", weekday: 3, startTime: "18:00", endTime: "22:00" }],
      }),
    ).toEqual([]);
  });
  it("counts paid hours without the break", () => {
    expect(
      workedHours({
        startsAt: "2026-12-07T09:00:00Z",
        endsAt: "2026-12-07T17:00:00Z",
        breakMinutes: 30,
      }),
    ).toBe(7.5);
  });
});

describe("rota weeks", () => {
  it("finds the Monday of any date", () => {
    expect(mondayOf("2026-12-02")).toBe("2026-11-30"); // Wednesday
    expect(mondayOf("2026-12-06")).toBe("2026-11-30"); // Sunday
    expect(parseWeek("bad", "2026-12-02")).toBe("2026-11-30");
  });
  it("handles overnight shifts and British Summer Time", () => {
    expect(shiftTimes("2026-12-04", "18:00", "02:00")).toEqual({
      startsAt: "2026-12-04T18:00:00.000Z",
      endsAt: "2026-12-05T02:00:00.000Z",
    });
    expect(shiftTimes("2026-07-01", "09:00", "17:00")?.startsAt).toBe("2026-07-01T08:00:00.000Z");
    expect(weekBounds("2026-03-23")).toEqual({
      startIso: "2026-03-23T00:00:00.000Z",
      endIso: "2026-03-29T23:00:00.000Z", // clocks go forward on 29/03/2026
    });
  });
});
