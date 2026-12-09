/**
 * Pure summaries for the staff home's cards (tested without a database).
 */

/** Statuses that are still open on a person's request (L adds clarification_requested). */
const OPEN_STATUSES = new Set(["pending", "clarification_requested"]);

export type RequestRow = { status: string | null; starts_on?: string; ends_on?: string };

/**
 * The person's own requests at a glance: how many are still open (waiting for a decision or for
 * their reply), and when their next approved time off starts (today when it has started).
 * Statuses are read as stored text, so new statuses never count as approved.
 */
export function requestSummary(
  leave: RequestRow[],
  availability: RequestRow[],
  today: string,
): { waiting: number; nextLeave: string | null } {
  const waiting = [...leave, ...availability].filter((r) =>
    OPEN_STATUSES.has(r.status ?? ""),
  ).length;
  const upcoming = leave
    .filter((r) => r.status === "approved" && r.starts_on && r.ends_on && r.ends_on >= today)
    .map((r) => (r.starts_on! < today ? today : r.starts_on!))
    .sort();
  return { waiting, nextLeave: upcoming[0] ?? null };
}

export type SopDoc = {
  id: string;
  title: string;
  current_version_id: string | null;
  archived_at: string | null;
};
export type SopVersion = {
  id: string;
  status: string;
  target_role_ids: string[] | null;
  target_location_ids: string[] | null;
};

/**
 * Published procedures aimed at this person: the live document's current version is published,
 * and it targets every role or theirs, and every property or one of theirs. (SOPs carry no
 * department tag; department module grants already decide whether the person has SOPs at all.)
 * The same rule as the procedures_for_me AI tool.
 */
export function proceduresForPerson(
  docs: SopDoc[],
  versions: SopVersion[],
  who: { roleId: string; locationIds: string[]; allLocations: boolean },
): SopDoc[] {
  const published = new Map(versions.filter((v) => v.status === "published").map((v) => [v.id, v]));
  return docs.filter((d) => {
    if (d.archived_at || !d.current_version_id) return false;
    const v = published.get(d.current_version_id);
    if (!v) return false;
    const roles = v.target_role_ids ?? [];
    const locs = v.target_location_ids ?? [];
    const roleOk = roles.length === 0 || roles.includes(who.roleId);
    const locOk =
      locs.length === 0 || who.allLocations || locs.some((l) => who.locationIds.includes(l));
    return roleOk && locOk;
  });
}
