import type { RotaShift } from "./data";
import { bandOn, type YoungBand } from "./young-workers";

export const DAY_SORTS = ["start", "finish", "first", "last", "department", "length"] as const;
export type DaySort = (typeof DAY_SORTS)[number];

export type DayRow = {
  membershipId: string | null;
  name: string;
  /** In time order. */
  shifts: RotaShift[];
  /** Two or more shifts on the day (a split shift). */
  split: boolean;
  young: "u16" | "u18" | null;
  firstStart: string;
  lastEnd: string;
  workedMinutes: number;
};

const minutes = (s: RotaShift) =>
  Math.max(0, (Date.parse(s.ends_at) - Date.parse(s.starts_at)) / 60000 - s.break_minutes);
const lastName = (name: string) => name.trim().split(/\s+/).at(-1) ?? name;
const byText = (a: string, b: string) => a.localeCompare(b, "en-GB", { sensitivity: "base" });

/**
 * The day timeline's rows: one per person with all their shifts that day (a
 * split shift is two bars on one row), then each open shift on its own row.
 */
export function dayRows(input: {
  day: string;
  shifts: RotaShift[];
  names: Map<string, string>;
  departments: Map<string, string>;
  bands: YoungBand[];
  sort: DaySort;
}): DayRow[] {
  const sorted = [...input.shifts].sort(
    (a, b) => a.starts_at.localeCompare(b.starts_at) || a.id.localeCompare(b.id),
  );
  const row = (membershipId: string | null, name: string, shifts: RotaShift[]): DayRow => ({
    membershipId,
    name,
    shifts,
    split: shifts.length > 1,
    young: membershipId ? bandOn(input.bands, membershipId, input.day) : null,
    firstStart: shifts[0].starts_at,
    lastEnd: shifts.reduce((m, s) => (s.ends_at > m ? s.ends_at : m), shifts[0].ends_at),
    workedMinutes: shifts.reduce((n, s) => n + minutes(s), 0),
  });

  const byPerson = new Map<string, RotaShift[]>();
  const open: DayRow[] = [];
  for (const s of sorted) {
    if (!s.membership_id) open.push(row(null, "", [s]));
    else byPerson.set(s.membership_id, [...(byPerson.get(s.membership_id) ?? []), s]);
  }
  const people = [...byPerson].map(([id, shifts]) => row(id, input.names.get(id) ?? "", shifts));
  const dept = (r: DayRow) =>
    (r.shifts[0].department_id && input.departments.get(r.shifts[0].department_id)) || "￿";
  const compare: Record<DaySort, (a: DayRow, b: DayRow) => number> = {
    start: (a, b) => a.firstStart.localeCompare(b.firstStart),
    finish: (a, b) => a.lastEnd.localeCompare(b.lastEnd),
    first: (a, b) => byText(a.name, b.name),
    last: (a, b) => byText(lastName(a.name), lastName(b.name)) || byText(a.name, b.name),
    department: (a, b) => byText(dept(a), dept(b)) || a.firstStart.localeCompare(b.firstStart),
    length: (a, b) => b.workedMinutes - a.workedMinutes,
  };
  people.sort(
    (a, b) =>
      compare[input.sort](a, b) ||
      a.firstStart.localeCompare(b.firstStart) ||
      byText(a.name, b.name) ||
      (a.membershipId ?? "").localeCompare(b.membershipId ?? ""),
  );
  return [...people, ...open];
}
