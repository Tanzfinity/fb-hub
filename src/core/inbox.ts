/**
 * My work (Phase A4): the one inbox. Pure helpers; the page and the counts route read the data
 * (RLS as the signed-in person) and pass it in. No HR, pay or spa consultation data goes here.
 */

/** The parts of the My work count. A part left out is one the person may not see. */
export type InboxParts = {
  /** Approvals waiting for them (approvers only). */
  approvals?: number | null;
  /** Their open Action Centre items. */
  actions?: number | null;
  /** Their unread notifications. */
  unread?: number | null;
};

/** The one My work count: the parts the person may see, or null if any of them failed. */
export function inboxCount(parts: InboxParts): number | null {
  let total = 0;
  for (const value of Object.values(parts)) {
    if (value === undefined) continue;
    if (value === null) return null;
    total += value;
  }
  return total;
}

export type WaitingKind = "leave" | "availability" | "swap" | "issue" | "fault";

/** One thing the person asked for or reported, in a shape shared by every source. */
export type WaitingRow = {
  kind: WaitingKind;
  id: string;
  /** Membership for requests and swaps; user for issues and faults. */
  ownerId: string | null;
  status: string;
  /** When it was asked for or reported (ISO). */
  at: string;
  /** The issue or fault title; null for requests and swaps. */
  title: string | null;
  /** Request dates (start and end, YYYY-MM-DD); never a note or reason. */
  startsOn?: string | null;
  endsOn?: string | null;
};

// The statuses that still wait on someone else. Kept here because Core never imports from a
// module; they match OPEN_STATUSES in the rota requests and maintenance modules, the shift
// swap check constraint ('offered', 'accepted') and incident_reports (anything not resolved).
const STILL_WAITING: Record<WaitingKind, (status: string) => boolean> = {
  leave: (s) => s === "pending" || s === "clarification_requested",
  availability: (s) => s === "pending" || s === "clarification_requested",
  swap: (s) => s === "offered" || s === "accepted",
  issue: (s) => s !== "resolved",
  fault: (s) => s === "reported" || s === "assigned" || s === "waiting",
};

const BY_MEMBERSHIP: ReadonlySet<WaitingKind> = new Set(["leave", "availability", "swap"]);

/** The person's own requests, swaps, issues and faults still waiting, newest first. */
export function waitingOnOthers(
  rows: WaitingRow[],
  me: { userId: string; membershipId: string | null },
): WaitingRow[] {
  return rows
    .filter((r) => {
      const owner = BY_MEMBERSHIP.has(r.kind) ? me.membershipId : me.userId;
      return owner !== null && r.ownerId === owner && STILL_WAITING[r.kind](r.status);
    })
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
