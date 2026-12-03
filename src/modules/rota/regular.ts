import { addDays } from "@/core/time";

/**
 * Regular schedules: a person's usual shifts, every week or every other week.
 * Pure, so which weeks a fortnightly shift falls in is unit-tested.
 */
export type RegularShift = {
  id: string;
  membershipId: string;
  departmentId: string | null;
  weekday: number;
  start: string;
  end: string;
  breakMinutes: number;
  roleLabel: string | null;
  everyWeeks: 1 | 2;
  /** A Monday; for every other week, the weeks counted from it (0, 2, 4 …). */
  anchorWeek: string;
  startsOn: string;
  endsOn: string | null;
};

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/** Whether a regular shift falls in the week starting `monday`. */
export function inWeek(r: Pick<RegularShift, "everyWeeks" | "anchorWeek">, monday: string) {
  if (r.everyWeeks === 1) return true;
  const weeks = Math.round(daysBetween(r.anchorWeek, monday) / 7);
  return ((weeks % 2) + 2) % 2 === 0;
}

/** The dated shifts a set of regular shifts gives in one week. */
export function regularForWeek(rows: readonly RegularShift[], monday: string) {
  const out: (RegularShift & { date: string })[] = [];
  for (const r of rows) {
    if (!inWeek(r, monday)) continue;
    const date = addDays(monday, r.weekday - 1);
    if (date < r.startsOn || (r.endsOn && date > r.endsOn)) continue;
    out.push({ ...r, date });
  }
  return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}
