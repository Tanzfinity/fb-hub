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
