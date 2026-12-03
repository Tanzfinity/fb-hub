/**
 * Pure helpers for the workforce reports. Attendance patterns are prompts for a
 * supportive conversation, never an automatic judgement.
 */

export type AttendanceRow = {
  shifts: number;
  late_count: number;
  no_shows: number;
  early_count: number;
};

export const PATTERN = { late: 3, noShows: 2, early: 3 } as const;

/** Which patterns in a period are worth a conversation (may be none). */
export function attendancePatterns(r: AttendanceRow): ("late" | "no_show" | "early")[] {
  const out: ("late" | "no_show" | "early")[] = [];
  if (r.late_count >= PATTERN.late) out.push("late");
  if (r.no_shows >= PATTERN.noShows) out.push("no_show");
  if (r.early_count >= PATTERN.early) out.push("early");
  return out;
}

/** Weeks where someone worked more than their contracted hours (minutes over). */
export function overtimeWeeks(
  rows: {
    membership_id: string;
    full_name: string;
    week_start: string;
    worked_minutes: number;
    contracted_hours: number | null;
  }[],
) {
  return rows
    .filter((r) => r.contracted_hours != null && r.worked_minutes > Number(r.contracted_hours) * 60)
    .map((r) => ({
      membershipId: r.membership_id,
      name: r.full_name,
      weekStart: r.week_start,
      workedMinutes: r.worked_minutes,
      contractedHours: Number(r.contracted_hours),
      overMinutes: r.worked_minutes - Math.round(Number(r.contracted_hours) * 60),
    }))
    .sort((a, b) => b.overMinutes - a.overMinutes);
}

/** Qualifications that have expired or expire within `days` of today. */
export function expiringCertificates<C extends { expires_on: string | null }>(
  certs: C[],
  today: string,
  soon: string,
) {
  return certs
    .filter((c) => c.expires_on && c.expires_on <= soon)
    .map((c) => ({ ...c, expired: (c.expires_on as string) < today }))
    .sort((a, b) => (a.expires_on as string).localeCompare(b.expires_on as string));
}
