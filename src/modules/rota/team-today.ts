import { addDays, isoToLondonLocal, londonLocalToIso } from "@/core/time";
import { mondayOf, weekDays } from "./week";

/**
 * The staff phone Rota tab (owner approved board ST2, 18/12/2026). Pure, so it is tested
 * without a database. Pass shifts as announced (asAnnounced): RLS already limits colleagues'
 * shifts to the published rota where the person works (rota.view).
 */

type TeamShift = {
  id: string;
  membership_id: string | null;
  location_id: string;
  starts_at: string;
  ends_at: string;
  role_label: string | null;
};

/** Who is working today: every named shift that overlaps today (London) at this property. */
export function teamToday<T extends TeamShift>(
  shifts: T[],
  opts: { today: string; me: string; locationId: string | null },
): (T & { isMe: boolean })[] {
  const start = londonLocalToIso(`${opts.today}T00:00`)!;
  const end = londonLocalToIso(`${addDays(opts.today, 1)}T00:00`)!;
  return shifts
    .filter((s) => s.membership_id)
    .filter((s) => !opts.locationId || s.location_id === opts.locationId)
    .filter((s) => s.starts_at < end && s.ends_at > start)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id.localeCompare(b.id))
    .map((s) => ({ ...s, isMe: s.membership_id === opts.me }));
}

type MyShift = { id: string; starts_at: string; ends_at: string; break_minutes?: number };

/** This week (Monday to Sunday) with my shifts on the day they start, and the paid hours. */
export function myWeek<T extends MyShift>(
  shifts: T[],
  today: string,
): { days: { date: string; isToday: boolean; shifts: T[] }[]; hours: number } {
  const days = weekDays(mondayOf(today)).map((date) => ({
    date,
    isToday: date === today,
    shifts: shifts
      .filter((s) => isoToLondonLocal(s.starts_at).slice(0, 10) === date)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
  }));
  const minutes = days
    .flatMap((d) => d.shifts)
    .reduce(
      (sum, s) =>
        sum +
        Math.max(
          0,
          (Date.parse(s.ends_at) - Date.parse(s.starts_at)) / 60000 - (s.break_minutes ?? 0),
        ),
      0,
    );
  return { days, hours: Math.round((minutes / 60) * 10) / 10 };
}
