import { addDays } from "@/core/time";

/**
 * First 90 days (keeping new starters): check-in dates and the facts-only signs. Pure functions;
 * the database decides who may see what (public.ns_* functions).
 */

export const CHECKIN_DAYS = [7, 30, 60, 90] as const;
export type CheckinDay = (typeof CHECKIN_DAYS)[number];

export const RATINGS = ["good", "some_concerns", "worried"] as const;
export type Rating = (typeof RATINGS)[number];

/** How long a plan and its check-ins can be kept: the limits of private.hr_retention_kinds, 3 months to 6 years. */
export const KEEP_MONTHS = [3, 6, 12, 18, 24, 36, 48, 60, 72] as const;

/** Signs in the order they are shown. Facts to talk about, never a score. */
export const SIGN_KEYS = [
  "checkin_overdue",
  "late",
  "missed",
  "hours_down",
  "requests",
  "sickness",
] as const;
export type SignKey = (typeof SIGN_KEYS)[number];

/** The date a check-in is due: the start date plus the day number (YYYY-MM-DD). */
export function checkinDue(startsOn: string, day: number): string {
  return addDays(startsOn, day);
}

/** In the first 90 days: from the start date up to and including day 90. */
export function isNewStarter(startsOn: string | null, today: string): boolean {
  if (!startsOn) return false;
  return startsOn <= today && today <= addDays(startsOn, 90);
}

/** The first check-in not yet done, with how many days it is overdue (0 if not yet due). */
export function nextCheckin(
  startsOn: string,
  doneDays: readonly number[],
  today: string,
): { day: CheckinDay; dueOn: string; overdueDays: number } | null {
  const day = CHECKIN_DAYS.find((d) => !doneDays.includes(d));
  if (day === undefined) return null;
  const dueOn = checkinDue(startsOn, day);
  const overdueDays = Math.max(
    0,
    Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${dueOn}T12:00:00Z`)) / 86_400_000),
  );
  return { day, dueOn, overdueDays };
}

/** Signs grouped per person, known keys only, in SIGN_KEYS order. */
export function signsByPerson(
  rows: readonly { membership_id: string; sign: string; n: number }[],
): Map<string, { sign: SignKey; n: number }[]> {
  const map = new Map<string, { sign: SignKey; n: number }[]>();
  for (const key of SIGN_KEYS) {
    for (const r of rows) {
      if (r.sign !== key) continue;
      const list = map.get(r.membership_id) ?? [];
      list.push({ sign: key, n: r.n });
      map.set(r.membership_id, list);
    }
  }
  return map;
}
