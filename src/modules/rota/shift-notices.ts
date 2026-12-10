import { z } from "zod";

/** Hours before a shift that the reminder goes out (0 = off). Matches the rota_settings check. */
export const REMINDER_HOURS = [0, 1, 2, 4, 12] as const;
/** Minutes after the start before a "not clocked in" alert (0 = off). Matches the rota_settings check. */
export const LATE_ALERT_MINUTES = [0, 10, 15, 30] as const;

export const DEFAULT_REMINDER_HOURS = 2;
export const DEFAULT_LATE_ALERT_MINUTES = 15;

const oneOf = (allowed: readonly number[], fallback: number) =>
  z.preprocess(
    (v) => (v === null || v === undefined || v === "" ? fallback : Number(v)),
    z.number().refine((n) => allowed.includes(n)),
  );

const schema = z.object({
  reminderHours: oneOf(REMINDER_HOURS, DEFAULT_REMINDER_HOURS),
  lateAlertMinutes: oneOf(LATE_ALERT_MINUTES, DEFAULT_LATE_ALERT_MINUTES),
});

/** Reads the two shift-notice fields from a form; null when either value is not allowed. */
export function parseShiftNoticeSettings(input: {
  reminderHours: FormDataEntryValue | null;
  lateAlertMinutes: FormDataEntryValue | null;
}): { reminderHours: number; lateAlertMinutes: number } | null {
  const parsed = schema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
