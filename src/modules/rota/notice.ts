/**
 * Shift notice: how much notice people had when they were told about a shift.
 * The notice window is the business's own planning setting (rota_settings.notice_window_hours);
 * the Employment Rights Act 2025 notice periods are not set yet, so nothing here is the
 * legal rule and nothing works out payments.
 */

/** Matches the rota_settings check (1 hour to 8 weeks). */
export const MIN_WINDOW_HOURS = 1;
export const MAX_WINDOW_HOURS = 1344;
export const DEFAULT_WINDOW_HOURS = 168;
/** The choices offered on the page: 1, 2, 3, 4 and 5 days, then 1 to 4 weeks. */
export const WINDOW_OPTIONS = [24, 48, 72, 96, 120, 168, 336, 504, 672] as const;

export type NoticeKind = "new" | "changed" | "added" | "removed" | "cancelled";

/** Whole days and hours of notice; late = told after the shift had started. */
export function splitNotice(minutes: number): { days: number; hours: number; late: boolean } {
  if (minutes < 0) return { days: 0, hours: 0, late: true };
  return {
    days: Math.floor(minutes / 1440),
    hours: Math.floor((minutes % 1440) / 60),
    late: false,
  };
}

/** Less notice than the window (late notice always counts). */
export function isShort(minutes: number, windowHours: number): boolean {
  return minutes < windowHours * 60;
}

/** A window from a form: a whole number of hours within the allowed range, else null. */
export function parseWindow(value: FormDataEntryValue | null | undefined): number | null {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n >= MIN_WINDOW_HOURS && n <= MAX_WINDOW_HOURS ? n : null;
}

export function summariseNotices(
  rows: { membership_id: string; notice_minutes: number }[],
  windowHours: number,
): { total: number; short: number; peopleShort: number } {
  const shortRows = rows.filter((r) => isShort(r.notice_minutes, windowHours));
  return {
    total: rows.length,
    short: shortRows.length,
    peopleShort: new Set(shortRows.map((r) => r.membership_id)).size,
  };
}
