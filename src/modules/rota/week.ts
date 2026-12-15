import { addDays, londonLocalToIso } from "@/core/time";

/** Monday (YYYY-MM-DD) of the week containing a date. */
export function mondayOf(date: string): string {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

/** A valid Monday from the URL, or the current week's Monday. */
export function parseWeek(value: unknown, today: string): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return mondayOf(value);
  return mondayOf(today);
}

export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** UTC instants for the start and end of a London week. */
export function weekBounds(monday: string) {
  return {
    startIso: londonLocalToIso(`${monday}T00:00`)!,
    endIso: londonLocalToIso(`${addDays(monday, 7)}T00:00`)!,
  };
}

/**
 * A shift's start and end from a London date and times. An end at or before
 * the start means the shift finishes the next day (e.g. 18:00–02:00).
 */
export function shiftTimes(date: string, start: string, end: string) {
  const startsAt = londonLocalToIso(`${date}T${start}`);
  const endDate = end <= start ? addDays(date, 1) : date;
  const endsAt = londonLocalToIso(`${endDate}T${end}`);
  return startsAt && endsAt ? { startsAt, endsAt } : null;
}

/**
 * The days of a longer read-only view: two weeks from the Monday of `start`,
 * or the calendar month containing `start`. Also gives the previous and next start.
 */
/** The most days a free date range shows (owner, 15/12/2026): a month's worth. */
export const MAX_RANGE_DAYS = 31;

export function rangeDays(
  start: string,
  span: "fortnight" | "month" | "custom",
  end?: string,
): { days: string[]; prev: string; next: string; clipped: boolean } {
  if (span === "custom") {
    // A reversed range is swapped; a long one shows its first 31 days and says so.
    const [from, to] = end && end < start ? [end, start] : [start, end ?? start];
    const days: string[] = [];
    for (let d = from; d <= to && days.length < MAX_RANGE_DAYS; d = addDays(d, 1)) days.push(d);
    const clipped = days[days.length - 1] < to;
    return {
      days,
      prev: addDays(from, -days.length),
      next: addDays(from, days.length),
      clipped,
    };
  }
  if (span === "fortnight") {
    const monday = mondayOf(start);
    return {
      days: Array.from({ length: 14 }, (_, i) => addDays(monday, i)),
      prev: addDays(monday, -14),
      next: addDays(monday, 14),
      clipped: false,
    };
  }
  const first = `${start.slice(0, 7)}-01`;
  const [y, m] = first.split("-").map(Number);
  const nextFirst = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const prevFirst = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
  const days: string[] = [];
  for (let d = first; d < nextFirst; d = addDays(d, 1)) days.push(d);
  return { days, prev: prevFirst, next: nextFirst, clipped: false };
}
