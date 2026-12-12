import { londonLocalToIso } from "@/core/time";
import type { MealGuests, RotaEventLine } from "./guests";

export type BusyDay = { date: string; dinners: number | null; events: RotaEventLine[] };
export type BusyWeek = {
  days: BusyDay[];
  /** The busiest day (most dinners and event guests): "Add a shift" opens on it. */
  busiest: string;
  /** The department with the fewest people on the busiest evening, or null. */
  staffing: { date: string; department: string; people: number } | null;
};

type Shift = {
  membershipId: string | null;
  departmentId: string | null;
  startsAt: string;
  endsAt: string;
};

/** Days at least this much above the week's average dinners are busy. */
const BUSY_FACTOR = 1.25;
/** The note names at most this many days: the busiest, listed in date order. */
const MAX_DAYS = 3;
/** "The evening" for staffing: London 18:00 to 22:00. */
const EVENING = ["18:00", "22:00"] as const;

/**
 * The "Busy days this week" note (FINAL-rota board): days with a confirmed event, or with
 * dinners at least 25% above the week's average. Only real figures: no known dinners and no
 * events gives null, and the note is hidden.
 */
export function busyDays(input: {
  days: string[];
  guests: Record<string, MealGuests>;
  events: Record<string, RotaEventLine[]>;
  shifts: Shift[];
  departments: { id: string; name: string }[];
}): BusyWeek | null {
  const known = input.days
    .map((d) => input.guests[d]?.dinner)
    .filter((n): n is number => n !== null && n !== undefined);
  const average = known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
  const busy: BusyDay[] = [];
  for (const date of input.days) {
    const dinners = input.guests[date]?.dinner ?? null;
    const events = input.events[date] ?? [];
    const many = dinners !== null && average !== null && dinners >= average * BUSY_FACTOR;
    if (events.length || many) busy.push({ date, dinners: many ? dinners : null, events });
  }
  if (!busy.length) return null;

  const score = (d: BusyDay) => (d.dinners ?? 0) + d.events.reduce((a, e) => a + e.guests, 0);
  const top = busy.reduce((a, b) => (score(b) > score(a) ? b : a));
  const shown = [...busy]
    .sort((a, b) => score(b) - score(a) || a.date.localeCompare(b.date))
    .slice(0, MAX_DAYS)
    .sort((a, b) => a.date.localeCompare(b.date));
  const from = Date.parse(londonLocalToIso(`${top.date}T${EVENING[0]}`) ?? "");
  const to = Date.parse(londonLocalToIso(`${top.date}T${EVENING[1]}`) ?? "");
  const people = new Map<string, Set<string>>();
  for (const s of input.shifts) {
    if (!s.membershipId || !s.departmentId) continue;
    if (Date.parse(s.startsAt) < to && Date.parse(s.endsAt) > from)
      people.set(s.departmentId, (people.get(s.departmentId) ?? new Set()).add(s.membershipId));
  }
  let staffing: BusyWeek["staffing"] = null;
  for (const d of input.departments) {
    const n = people.get(d.id)?.size ?? 0;
    if (n > 0 && (!staffing || n < staffing.people))
      staffing = { date: top.date, department: d.name, people: n };
  }
  return { days: shown, busiest: top.date, staffing };
}
