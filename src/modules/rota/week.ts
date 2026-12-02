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
