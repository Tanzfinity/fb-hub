import { describe, expect, it } from "vitest";
import type { TimesheetRow } from "@/modules/time/data";
import { timesheetSection, type TimesheetWords } from "./timesheets-core";

const w: TimesheetWords = {
  columns: {
    date: "Date",
    person: "Person",
    property: "Property",
    shift: "Shift",
    clockIn: "Clocked in",
    clockOut: "Clocked out",
    breaks: "Break",
    hours: "Hours worked",
    problem: "Problem",
  },
  notOnRota: "Not on the rota",
  missedClockIn: "Missed clock-in",
  flag: (f) => ("minutes" in f ? `${f.kind} ${f.minutes}` : f.kind),
  day: (d) => d,
  total: (s) => `Total (${s} shifts)`,
  problems: (c) => `${c} problems`,
  empty: "No shifts",
};

const shift = {
  id: "s1",
  membershipId: "p1",
  startsAt: "2026-12-01T17:00:00Z",
  endsAt: "2026-12-01T23:00:00Z",
  breakMinutes: 30,
};
const row = (over: Partial<TimesheetRow> = {}): TimesheetRow =>
  ({
    entry: {
      id: "e1",
      membershipId: "p1",
      shiftId: "s1",
      clockInAt: "2026-12-01T17:00:00Z",
      clockOutAt: "2026-12-01T23:00:00Z",
      status: "approved",
    },
    shift,
    variance: 0,
    breakMinutes: 30,
    paidMinutes: 330,
    flags: [],
    ...over,
  }) as TimesheetRow;

describe("timesheetSection", () => {
  it("puts problems first, reds only the cells that are wrong and counts them", () => {
    const names = new Map([
      ["p1", "Liam"],
      ["p2", "Sofia"],
    ]);
    const { section, counts } = timesheetSection(
      [
        {
          property: null,
          names,
          rows: [
            row(),
            row({
              entry: { ...row().entry, id: "e2", clockInAt: "2026-12-02T17:14:00Z" },
              flags: [{ kind: "late", minutes: 14 }],
            }),
            row({
              entry: { ...row().entry, id: "e3", clockInAt: "2026-12-03T17:00:00Z" },
              breakMinutes: 52,
              flags: [{ kind: "long_break", minutes: 22 }],
            }),
          ],
          noShows: [{ ...shift, id: "s9", membershipId: "p2", startsAt: "2026-12-02T07:00:00Z" }],
        },
      ],
      w,
    );
    // Date, Person, Shift(2), In(3), Out(4), Break(5), Hours(6), Problem(7)
    expect(section.rows.map((r) => r[8 - 1])).toEqual([
      "Missed clock-in",
      "late 14",
      "long_break 22",
      "",
    ]);
    expect(section.problems).toEqual([[3, 4, 7], [3, 7], [5, 7], undefined]);
    expect(counts).toMatchObject({ shifts: 3, late: 1, missed: 1, longBreak: 1, problemRows: 3 });
    expect(section.total).toEqual([
      "Total (3 shifts)",
      null,
      null,
      null,
      null,
      null,
      16.5,
      "3 problems",
    ]);
    expect(section.totalProblems).toEqual([7]);
  });

  it("adds a Property column when the report covers several properties, and has no red when all is well", () => {
    const names = new Map([["p1", "Liam"]]);
    const { section, counts } = timesheetSection(
      [
        { property: "Riverside", names, rows: [row()], noShows: [] },
        { property: "Harbour", names, rows: [], noShows: [] },
      ],
      w,
    );
    expect(section.columns.map((c) => c.label)).toContain("Property");
    expect(section.rows[0][2]).toBe("Riverside");
    expect(section.problems).toEqual([undefined]);
    expect(section.totalProblems).toEqual([]);
    expect(counts.problemRows).toBe(0);
  });
});
