import type { Cell, Section } from "@/lib/report-file/model";
import type { Flag, Shift } from "@/modules/time/attendance";
import type { TimesheetRow } from "@/modules/time/data";
import { isoToLondonLocal } from "@/core/time";

/** The words the table needs, already translated. */
export type TimesheetWords = {
  columns: {
    date: string;
    person: string;
    property: string;
    shift: string;
    clockIn: string;
    clockOut: string;
    breaks: string;
    hours: string;
    problem: string;
  };
  notOnRota: string;
  missedClockIn: string;
  flag: (f: Flag) => string;
  day: (isoDay: string) => string;
  total: (shifts: number) => string;
  problems: (count: number) => string;
  empty: string;
};

export type TimesheetCounts = {
  shifts: number;
  minutes: number;
  late: number;
  missed: number;
  longBreak: number;
  early: number;
  notClockedOut: number;
  other: number;
  /** Rows with at least one problem. */
  problemRows: number;
};

type Line = {
  sortKey: string;
  cells: Cell[];
  red: number[];
};

const hhmm = (iso: string | null | undefined) => (iso ? isoToLondonLocal(iso).slice(11, 16) : "");

/**
 * The timesheets report table: every clocked shift and every missed clock-in, problems first
 * then by date and person. Red cells (owner, 10/12/2026): late → clocked in; left early,
 * overtime or no clock-out → clocked out; long or short break → break; clocked away from the
 * property → clocked in; not on the rota → shift; the Problem column always names it.
 */
export function timesheetSection(
  input: {
    property: string | null;
    rows: TimesheetRow[];
    noShows: Shift[];
    names: Map<string, string>;
  }[],
  w: TimesheetWords,
): { section: Section; counts: TimesheetCounts } {
  const withProperty = input.length > 1;
  const c = w.columns;
  const columns = [
    c.date,
    c.person,
    ...(withProperty ? [c.property] : []),
    c.shift,
    c.clockIn,
    c.clockOut,
    c.breaks,
    c.hours,
    c.problem,
  ];
  const off = withProperty ? 1 : 0;
  const col = {
    shift: 2 + off,
    clockIn: 3 + off,
    clockOut: 4 + off,
    breaks: 5 + off,
    hours: 6 + off,
    problem: 7 + off,
  };
  const counts: TimesheetCounts = {
    shifts: 0,
    minutes: 0,
    late: 0,
    missed: 0,
    longBreak: 0,
    early: 0,
    notClockedOut: 0,
    other: 0,
    problemRows: 0,
  };
  const lines: Line[] = [];
  for (const block of input) {
    for (const r of block.rows) {
      const day = isoToLondonLocal(r.entry.clockInAt).slice(0, 10);
      const red = new Set<number>();
      for (const f of r.flags) {
        if (f.kind === "late") {
          counts.late++;
          red.add(col.clockIn);
        } else if (f.kind === "early") {
          counts.early++;
          red.add(col.clockOut);
        } else if (f.kind === "not_clocked_out") {
          counts.notClockedOut++;
          red.add(col.clockOut);
        } else if (f.kind === "long_break") {
          counts.longBreak++;
          red.add(col.breaks);
        } else {
          counts.other++;
          red.add(
            f.kind === "overtime"
              ? col.clockOut
              : f.kind === "missed_break"
                ? col.breaks
                : f.kind === "outside"
                  ? col.clockIn
                  : col.shift,
          );
        }
      }
      if (r.flags.length) red.add(col.problem);
      counts.shifts++;
      counts.minutes += r.paidMinutes;
      const planned = r.shift ? r.shift.breakMinutes : null;
      lines.push({
        sortKey: `${r.flags.length ? 0 : 1}|${r.entry.clockInAt}|${block.names.get(r.entry.membershipId) ?? ""}`,
        red: [...red],
        cells: [
          w.day(day),
          block.names.get(r.entry.membershipId) ?? "",
          ...(withProperty ? [block.property ?? ""] : []),
          r.shift ? `${hhmm(r.shift.startsAt)}–${hhmm(r.shift.endsAt)}` : w.notOnRota,
          hhmm(r.entry.clockInAt),
          hhmm(r.entry.clockOutAt) || "—",
          `${planned ?? "—"} / ${r.breakMinutes}`,
          Math.round((r.paidMinutes / 60) * 100) / 100,
          r.flags.map(w.flag).join("; "),
        ],
      });
    }
    for (const s of block.noShows) {
      counts.missed++;
      const day = isoToLondonLocal(s.startsAt).slice(0, 10);
      const name = block.names.get(s.membershipId ?? "") ?? "";
      lines.push({
        sortKey: `0|${s.startsAt}|${name}`,
        red: [col.clockIn, col.clockOut, col.problem],
        cells: [
          w.day(day),
          name,
          ...(withProperty ? [block.property ?? ""] : []),
          `${hhmm(s.startsAt)}–${hhmm(s.endsAt)}`,
          "—",
          "—",
          `${s.breakMinutes} / —`,
          0,
          w.missedClockIn,
        ],
      });
    }
  }
  lines.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  counts.problemRows = lines.filter((l) => l.red.length > 0).length;
  const totalCells: Cell[] = columns.map(() => null);
  totalCells[0] = w.total(counts.shifts);
  totalCells[col.hours] = Math.round((counts.minutes / 60) * 100) / 100;
  totalCells[col.problem] = w.problems(counts.problemRows);
  return {
    counts,
    section: {
      columns: columns.map((label, i) => ({
        label,
        kind: i === col.hours ? "number" : undefined,
        width: i === col.problem ? 2 : undefined,
      })),
      rows: lines.map((l) => l.cells),
      problems: lines.map((l) => (l.red.length ? l.red : undefined)),
      total: totalCells,
      totalProblems: counts.problemRows ? [col.problem] : [],
      empty: w.empty,
    },
  };
}
