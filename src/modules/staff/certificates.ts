export type CertificateStatus = "valid" | "expiring" | "expired" | "no_expiry";

/** Expiring = within 30 days. Dates are YYYY-MM-DD in the organisation's time zone. */
export function certificateStatus(expiresOn: string | null, today: string): CertificateStatus {
  if (!expiresOn) return "no_expiry";
  if (expiresOn < today) return "expired";
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 30);
  return expiresOn <= soon.toISOString().slice(0, 10) ? "expiring" : "valid";
}

/** The current certificate per name: the one that expires last (no expiry counts as latest). */
export function currentCertificates<T extends { name: string; expires_on: string | null }>(
  certs: T[],
): T[] {
  const latest = new Map<string, T>();
  for (const c of certs) {
    const prev = latest.get(c.name);
    if (
      !prev ||
      (prev.expires_on !== null && (c.expires_on === null || c.expires_on > prev.expires_on))
    )
      latest.set(c.name, c);
  }
  return [...latest.values()];
}

export type AssignedQualificationStatus = "done" | "overdue" | "to_do";

type AssignedLike = { certificate_id: string | null; due_on: string | null };

/**
 * A course or qualification set for a person: done once its certificate is recorded, overdue
 * after its complete-by date, otherwise to do. Dates are YYYY-MM-DD in the organisation's zone.
 */
export function assignedQualificationStatus(
  q: AssignedLike,
  today: string,
): AssignedQualificationStatus {
  if (q.certificate_id) return "done";
  return q.due_on && q.due_on < today ? "overdue" : "to_do";
}

const STATUS_ORDER: Record<AssignedQualificationStatus, number> = { overdue: 0, to_do: 1, done: 2 };

/** Overdue first, then to do by complete-by date (no date last), then done. */
export function sortAssignedQualifications<T extends AssignedLike>(items: T[], today: string): T[] {
  return [...items].sort((a, b) => {
    const s =
      STATUS_ORDER[assignedQualificationStatus(a, today)] -
      STATUS_ORDER[assignedQualificationStatus(b, today)];
    if (s !== 0) return s;
    if (a.due_on === b.due_on) return 0;
    if (!a.due_on) return 1;
    if (!b.due_on) return -1;
    return a.due_on < b.due_on ? -1 : 1;
  });
}

/** A certificate that has not been issued yet, or that ends before it starts ("" = no date). */
export function certificateDatesProblem(
  issuedOn: string,
  expiresOn: string,
  today: string,
): "certificateFuture" | "certificateDates" | null {
  if (issuedOn && issuedOn > today) return "certificateFuture";
  if (issuedOn && expiresOn && expiresOn < issuedOn) return "certificateDates";
  return null;
}
