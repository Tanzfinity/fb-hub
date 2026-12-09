import { addDays, londonLocalToIso } from "@/core/time";
import { workedHours, workingDate, type WtShift, type WtWarning } from "./working-time";

/**
 * Working Time checks for young workers (16–17, and a single flag for under-16s),
 * from the Working Time Regulations 1998 regs 5A, 6A, 10(2)–(3), 11(3) and (8),
 * 12(4)–(5) and 27A(3)–(4) (checked 09/12/2026, docs/COMPLIANCE_CHECKLIST.md §18).
 * The rota knows only an age band per date (public.rota_young_workers), never a
 * date of birth. These are planning aids, not legal advice.
 */
export type YoungBand = {
  membershipId: string;
  band: "u16" | "u18";
  fromDate: string;
  toDate: string;
};

export const YOUNG_RULES = [
  "young_daily_hours",
  "young_weekly_hours",
  "young_rest_between",
  "young_weekly_rest",
  "young_break",
  "young_night_core",
  "young_night_edge",
  "under_16",
] as const;
export type YoungRule = (typeof YOUNG_RULES)[number];

export const YOUNG = {
  DAILY_HOURS: 8,
  WEEKLY_HOURS: 40,
  REST_BETWEEN_HOURS: 12,
  WEEKLY_REST_HOURS: 48,
  WEEKLY_REST_MIN_HOURS: 36,
  BREAK_AFTER_HOURS: 4.5,
  MIN_BREAK_MINUTES: 30,
} as const;

export type YwWarning = {
  kind: YoungRule;
  membershipId: string;
  shiftId?: string;
  date?: string;
  value?: number;
  detail?: "reduced";
};

const H = 3_600_000;
const ms = (iso: string) => new Date(iso).getTime();
const round1 = (n: number) => Math.round(n * 10) / 10;

/** The person's age band on a London date, if they are under 18 then. */
export function bandOn(bands: YoungBand[], membershipId: string, date: string) {
  return (
    bands.find((b) => b.membershipId === membershipId && b.fromDate <= date && date <= b.toDate)
      ?.band ?? null
  );
}

/** Milliseconds of [start, end) inside London local [date from, date to) (to may be "24:00"). */
function overlap(start: number, end: number, date: string, from: string, to: string) {
  const a = ms(londonLocalToIso(`${date}T${from}`)!);
  const b =
    to === "24:00"
      ? ms(londonLocalToIso(`${addDays(date, 1)}T00:00`)!)
      : ms(londonLocalToIso(`${date}T${to}`)!);
  return Math.max(0, Math.min(end, b) - Math.max(start, a));
}

export function youngWorkerWarnings(input: {
  weekStartIso: string;
  weekEndIso: string;
  shifts: WtShift[];
  bands: YoungBand[];
}): YwWarning[] {
  const weekStart = ms(input.weekStartIso);
  const weekEnd = ms(input.weekEndIso);
  const out: YwWarning[] = [];
  const byPerson = new Map<string, WtShift[]>();
  for (const s of input.shifts)
    byPerson.set(s.membershipId, [...(byPerson.get(s.membershipId) ?? []), s]);

  for (const [person, all] of byPerson) {
    const shifts = [...all].sort((a, b) => ms(a.startsAt) - ms(b.startsAt));
    const inWeek = shifts.filter((s) => ms(s.startsAt) >= weekStart && ms(s.startsAt) < weekEnd);
    const band = (s: WtShift) => bandOn(input.bands, person, workingDate(s.startsAt));
    const young = inWeek.filter((s) => band(s));
    if (young.length === 0) continue;

    // Per shift: under 16, night work.
    for (const s of young) {
      const date = workingDate(s.startsAt);
      if (band(s) === "u16")
        out.push({ kind: "under_16", membershipId: person, shiftId: s.id, date });
      const a = ms(s.startsAt);
      const b = ms(s.endsAt);
      let core = 0;
      let edge = 0;
      for (let d = addDays(date, -1); d <= workingDate(s.endsAt); d = addDays(d, 1)) {
        core += overlap(a, b, d, "00:00", "04:00");
        edge += overlap(a, b, d, "22:00", "24:00") + overlap(a, b, d, "04:00", "06:00");
      }
      if (core > 0)
        out.push({ kind: "young_night_core", membershipId: person, shiftId: s.id, date });
      if (edge > 0)
        out.push({ kind: "young_night_edge", membershipId: person, shiftId: s.id, date });
    }

    // Per working day: 8 hours, and a 30-minute break when the day is over 4.5 hours
    // (a shift's break or a gap between that day's shifts counts).
    const days = new Map<string, WtShift[]>();
    for (const s of young) {
      const d = workingDate(s.startsAt);
      days.set(d, [...(days.get(d) ?? []), s]);
    }
    for (const [date, day] of days) {
      let total = 0;
      let reported = false;
      for (const s of day) {
        total += workedHours(s);
        if (!reported && total > YOUNG.DAILY_HOURS + 1e-9) {
          reported = true;
          const value = round1(day.reduce((n, x) => n + workedHours(x), 0));
          out.push({ kind: "young_daily_hours", membershipId: person, shiftId: s.id, date, value });
        }
      }
      if (total > YOUNG.BREAK_AFTER_HOURS + 1e-9) {
        const longestBreak = Math.max(...day.map((s) => s.breakMinutes));
        const longestGap = Math.max(
          0,
          ...day.slice(1).map((s, i) => (ms(s.startsAt) - ms(day[i].endsAt)) / 60_000),
        );
        if (Math.max(longestBreak, longestGap) < YOUNG.MIN_BREAK_MINUTES)
          out.push({
            kind: "young_break",
            membershipId: person,
            shiftId: day[0].id,
            date,
            value: longestBreak,
          });
      }
    }

    // 12 hours between working days, measured on the first shift of each day.
    for (let i = 1; i < shifts.length; i++) {
      const cur = shifts[i];
      if (ms(cur.startsAt) < weekStart || ms(cur.startsAt) >= weekEnd || !band(cur)) continue;
      const day = workingDate(cur.startsAt);
      if (workingDate(shifts[i - 1].startsAt) === day) continue;
      const lastEnd = Math.max(
        ...shifts
          .slice(0, i)
          .filter((s) => workingDate(s.startsAt) < day)
          .map((s) => ms(s.endsAt)),
      );
      const gap = (ms(cur.startsAt) - lastEnd) / H;
      if (gap < YOUNG.REST_BETWEEN_HOURS)
        out.push({
          kind: "young_rest_between",
          membershipId: person,
          shiftId: cur.id,
          date: day,
          value: round1(gap),
        });
    }

    // Weekly: 40 hours (no averaging) and 48 hours' rest (36 at the least).
    const weekHours = inWeek.reduce((n, s) => n + workedHours(s), 0);
    if (weekHours > YOUNG.WEEKLY_HOURS + 1e-9)
      out.push({ kind: "young_weekly_hours", membershipId: person, value: round1(weekHours) });
    let longest = 0;
    let cursor = weekStart;
    for (const s of shifts) {
      if (ms(s.endsAt) <= weekStart || ms(s.startsAt) >= weekEnd) continue;
      longest = Math.max(longest, ms(s.startsAt) - cursor);
      cursor = Math.max(cursor, ms(s.endsAt));
    }
    longest = Math.max(longest, weekEnd - cursor) / H;
    if (longest < YOUNG.WEEKLY_REST_HOURS)
      out.push({
        kind: "young_weekly_rest",
        membershipId: person,
        value: round1(longest),
        ...(longest < YOUNG.WEEKLY_REST_MIN_HOURS ? { detail: "reduced" as const } : {}),
      });
  }
  return out;
}

/** A rota warning: an adult Working Time warning or a young-worker one. */
export type RotaWarning = WtWarning | YwWarning;

const REPLACED = new Set(["rest_between", "break", "weekly_rest", "over_48_week", "average_48"]);

/**
 * Adds the young-worker warnings to the adult ones. For someone under 18 the
 * young-worker rules replace the adult rest, break and 48-hour rules: on the
 * shift's date for shift rules, in the week for weekly ones.
 */
export function withYoungWorkers(input: {
  adult: WtWarning[];
  shifts: WtShift[];
  bands: YoungBand[];
  weekStartIso: string;
  weekEndIso: string;
}): RotaWarning[] {
  if (input.bands.length === 0) return input.adult;
  const byId = new Map(input.shifts.map((s) => [s.id, s]));
  const youngInWeek = new Set(
    input.shifts
      .filter((s) => s.startsAt >= input.weekStartIso && s.startsAt < input.weekEndIso)
      .filter((s) => bandOn(input.bands, s.membershipId, workingDate(s.startsAt)))
      .map((s) => s.membershipId),
  );
  const adult = input.adult.filter((w) => {
    if (!REPLACED.has(w.kind)) return true;
    const sh = w.shiftId ? byId.get(w.shiftId) : undefined;
    return sh
      ? !bandOn(input.bands, w.membershipId, workingDate(sh.startsAt))
      : !youngInWeek.has(w.membershipId);
  });
  return [...adult, ...youngWorkerWarnings(input)];
}
