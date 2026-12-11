export const LICENCE_TYPES = [
  "premises",
  "club_premises",
  "personal",
  "temporary_event",
  "late_night_refreshment",
  "pavement",
  "music",
  "food_registration",
  "gambling_permit",
  "other",
  "premises_scotland",
  "personal_scotland",
  "occasional",
] as const;
export type LicenceType = (typeof LICENCE_TYPES)[number];

export const LICENCE_STATUSES = [
  "active",
  "applied",
  "varied",
  "suspended",
  "surrendered",
  "expired",
] as const;
export type LicenceStatus = (typeof LICENCE_STATUSES)[number];

/** Reminder thresholds in days (Action Centre and notifications). */
export const LICENCE_REMIND_DAYS = [60, 14] as const;

export type LicenceDue = { kind: "expiry" | "fee_or_renewal"; on: string; daysLeft: number };

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * The next date that matters for a licence, or null. A licence with no expiry (e.g. an English personal
 * licence) has nothing due unless a fee or renewal date is recorded. A fee or renewal date that has passed
 * is ignored rather than shown as expired; a passed expiry date is reported with negative days.
 * Surrendered and expired licences have nothing due.
 */
export function licenceDue(
  licence: { expiresOn: string | null; nextDateOn: string | null; status: LicenceStatus },
  today: string,
): LicenceDue | null {
  if (licence.status === "surrendered" || licence.status === "expired") return null;
  const options: LicenceDue[] = [];
  if (licence.expiresOn) {
    options.push({
      kind: "expiry",
      on: licence.expiresOn,
      daysLeft: daysBetween(today, licence.expiresOn),
    });
  }
  if (licence.nextDateOn) {
    const daysLeft = daysBetween(today, licence.nextDateOn);
    if (daysLeft >= 0) options.push({ kind: "fee_or_renewal", on: licence.nextDateOn, daysLeft });
  }
  if (options.length === 0) return null;
  return options.reduce((a, b) => (b.daysLeft < a.daysLeft ? b : a));
}
