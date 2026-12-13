import type { Approvals } from "@/components/approvals/approvals";

export type ApprovalKind = keyof Approvals;

/** One row of the hero's "Oldest requests" panel; the page fills in the words. */
export type OldestRow = {
  kind: ApprovalKind;
  id: string;
  /** When it started waiting (submitted or reported), for items that record it. */
  since: string | null;
  /** When the request is for (leave, shift claims and swaps), for items with no waiting time. */
  starts: string | null;
};

const SHOWN = 3;

/**
 * The hero's "next up" list (APP4 board): the items that have waited longest, from the times the
 * inbox already reads (procedures submitted, handovers submitted, issues reported). Requests that
 * record no waiting time (leave, shift claims, swaps) fill any space left, soonest first, so the
 * panel never claims an order the data does not hold. Availability rules have neither and are
 * left out.
 */
export function oldestRequests(a: Approvals): OldestRow[] {
  const waiting: OldestRow[] = [
    ...a.sops.flatMap((s) =>
      s.submittedAt
        ? [{ kind: "sops" as const, id: s.versionId, since: s.submittedAt, starts: null }]
        : [],
    ),
    ...a.handovers.map((h) => ({
      kind: "handovers" as const,
      id: h.id,
      since: h.submittedAt,
      starts: null,
    })),
    ...a.issues.map((i) => ({
      kind: "issues" as const,
      id: i.id,
      since: i.reportedAt,
      starts: null,
    })),
  ].sort((x, y) => Date.parse(x.since!) - Date.parse(y.since!));
  const dated: OldestRow[] = [
    ...a.leave.map((l) => ({ kind: "leave" as const, id: l.id, since: null, starts: l.startsOn })),
    ...a.claims.map((c) => ({
      kind: "claims" as const,
      id: c.id,
      since: null,
      starts: c.startsAt,
    })),
    ...a.swaps.map((w) => ({ kind: "swaps" as const, id: w.id, since: null, starts: w.startsAt })),
  ].sort((x, y) => Date.parse(x.starts!) - Date.parse(y.starts!));
  return [...waiting, ...dated].slice(0, SHOWN);
}
