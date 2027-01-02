import { DEADLINE_KINDS, type ActionItem } from "./action-centre";

/**
 * My work (design 2026-12-23, §6): one list, one grouping, one count. Home, My work and the red
 * number all use these. Pure: the pages read the person's Action Centre items (RLS as them).
 */
export const WORK_GROUPS = ["checks", "approve", "team"] as const;
export type WorkGroup = (typeof WORK_GROUPS)[number];

export type WorkItem = Pick<
  ActionItem,
  "kind" | "ref_id" | "title" | "detail" | "link" | "severity" | "due_at" | "snoozed_until"
>;

const APPROVE: ReadonlySet<string> = new Set([
  "leave_pending",
  "claim_pending",
  "swap_pending",
  "availability_pending",
  "timesheets_to_approve",
  "sop_review",
  "allergen_review",
  "checklist_countersign",
  "handover_unacknowledged",
  "audit_approval",
  "stocktake_approval",
  "refusal_review",
  "spa_online_request",
  "bill_to_approve",
  "day_unsigned",
]);

const TEAM: ReadonlySet<string> = new Set([
  "certificate_expiring",
  "qualification_missing",
  "qualification_expired",
  "new_starter_checkin",
  "starter_papers_unchecked",
  "six_months_soon",
  "one_to_one_due",
  "clock_in_missing",
  "open_shift_soon",
]);

/** The group an item belongs to; everything that is not a decision or about the team is a check. */
export function workGroupOf(kind: string): WorkGroup {
  return APPROVE.has(kind) ? "approve" : TEAM.has(kind) ? "team" : "checks";
}

const snoozed = (i: Pick<WorkItem, "snoozed_until">, now: number) =>
  !!i.snoozed_until && Date.parse(i.snoozed_until) > now;

/** Past a real deadline (for other kinds `due_at` is only when it began). */
export function isLate(i: Pick<WorkItem, "kind" | "due_at">, now: number): boolean {
  return DEADLINE_KINDS.has(i.kind) && !!i.due_at && Date.parse(i.due_at) < now;
}

/** Most serious first, then late, then oldest, then by id so the order never jumps. */
function byUrgency(now: number) {
  const due = (i: WorkItem) => (i.due_at ? Date.parse(i.due_at) : Number.POSITIVE_INFINITY);
  const cmp = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);
  return (a: WorkItem, b: WorkItem) =>
    a.severity - b.severity ||
    Number(isLate(b, now)) - Number(isLate(a, now)) ||
    cmp(due(a), due(b)) ||
    (a.ref_id < b.ref_id ? -1 : a.ref_id > b.ref_id ? 1 : 0);
}

/** The open items in their groups, in order. Items snoozed until later are left out. */
export function groupWork<T extends WorkItem>(
  items: readonly T[],
  now: number,
): Record<WorkGroup, T[]> {
  const out: Record<WorkGroup, T[]> = { checks: [], approve: [], team: [] };
  for (const i of items) if (!snoozed(i, now)) out[workGroupOf(i.kind)].push(i);
  for (const g of WORK_GROUPS) out[g].sort(byUrgency(now));
  return out;
}

/** How many things need the person: the red number. */
export function workCount(items: readonly Pick<WorkItem, "snoozed_until">[], now: number): number {
  return items.filter((i) => !snoozed(i, now)).length;
}
