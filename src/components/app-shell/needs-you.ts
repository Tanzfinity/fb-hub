import { DEADLINE_KINDS, type ActionItem } from "@/core/action-centre";
import { lateBy } from "@/core/late-by";
import type { HeaderAreaKey } from "./header-areas";
import type { NeedsYouItem } from "./header-menu-state";

export type NeedsYouKey = HeaderAreaKey | "regulatory";

/** The header area each Action Centre kind belongs to (where its page lives in the menu). */
const AREA_OF_KIND: Record<string, NeedsYouKey> = {
  briefing_unread: "briefing",
  task_overdue: "operations",
  handover_unacknowledged: "operations",
  sop_acknowledgement: "operations",
  sop_review: "operations",
  allergen_review: "fnb",
  allergen_unapproved: "fnb",
  allergen_unread: "fnb",
  stock_low: "fnb",
  stocktake_approval: "fnb",
  stocktake_open: "fnb",
  prep_open: "fnb",
  refusal_review: "fnb",
  event_numbers_due: "fnb",
  event_sheet_unissued: "fnb",
  event_task_mine: "fnb",
  supplier_review_due: "fnb",
  supplier_document_expiring: "fnb",
  delivery_unapproved_supplier: "fnb",
  clock_in_missing: "people",
  open_shift_soon: "people",
  leave_pending: "people",
  claim_pending: "people",
  swap_pending: "people",
  availability_pending: "people",
  timesheets_to_approve: "people",
  certificate_expiring: "people",
  qualification_missing: "people",
  qualification_expired: "people",
  training_due: "people",
  training_overdue: "people",
  checklist_overdue: "safety",
  checklist_countersign: "safety",
  corrective_action: "safety",
  cleaning_missed: "safety",
  temperature_missing: "safety",
  haccp_no_plan: "safety",
  haccp_review_due: "safety",
  haccp_change_recorded: "safety",
  incident_open: "safety",
  maintenance_urgent: "safety",
  maintenance_overdue: "safety",
  maintenance_mine: "safety",
  service_due: "safety",
  warranty_expiring: "safety",
  audit_approval: "safety",
  audit_action_overdue: "safety",
  audit_action_mine: "safety",
  audit_due: "safety",
  reg_assessment: "regulatory",
  reg_licence_due: "regulatory",
};

const MAX_ITEMS = 4;

/**
 * Up to four open Action Centre items for one header dropdown: critical or overdue first, then
 * by priority and due time. Snoozed items and kinds with no area are left out.
 */
export function itemsForArea(
  rows: readonly ActionItem[],
  area: NeedsYouKey,
  now: number,
): NeedsYouItem[] {
  const isUrgent = (i: ActionItem) =>
    i.severity === 1 || (DEADLINE_KINDS.has(i.kind) && lateBy(i.due_at, now) !== null);
  const due = (i: ActionItem) => (i.due_at ? Date.parse(i.due_at) : Number.POSITIVE_INFINITY);
  return rows
    .filter((i) => AREA_OF_KIND[i.kind] === area)
    .filter((i) => !(i.snoozed_until && Date.parse(i.snoozed_until) > now))
    .map((i) => ({ i, urgent: isUrgent(i) }))
    .sort(
      (a, b) =>
        Number(b.urgent) - Number(a.urgent) || a.i.severity - b.i.severity || due(a.i) - due(b.i),
    )
    .slice(0, MAX_ITEMS)
    .map(({ i, urgent }) => ({ title: i.title, detail: i.detail, href: i.link, urgent }));
}

export type NeedsYouAll = {
  /** Up to four items per area (areas with nothing get []). */
  areas: Record<NeedsYouKey, NeedsYouItem[]>;
  /** Open items across every area (snoozed and unmapped kinds left out). */
  total: number;
  urgent: number;
};

const ALL_KEYS: readonly NeedsYouKey[] = [
  "briefing",
  "operations",
  "fnb",
  "people",
  "safety",
  "rooms",
  "finance",
  "reports",
  "regulatory",
];

/** Every area's "Needs you" from one read of the Action Centre (All pages). */
export function needsYouByArea(rows: readonly ActionItem[], now: number): NeedsYouAll {
  const areas = Object.fromEntries(ALL_KEYS.map((k) => [k, itemsForArea(rows, k, now)])) as Record<
    NeedsYouKey,
    NeedsYouItem[]
  >;
  let total = 0;
  let urgent = 0;
  for (const i of rows) {
    if (!AREA_OF_KIND[i.kind]) continue;
    if (i.snoozed_until && Date.parse(i.snoozed_until) > now) continue;
    total += 1;
    if (i.severity === 1 || (DEADLINE_KINDS.has(i.kind) && lateBy(i.due_at, now) !== null))
      urgent += 1;
  }
  return { areas, total, urgent };
}
