import { DEADLINE_KINDS, type ActionItem } from "@/core/action-centre";
import { lateBy } from "@/core/late-by";
import type { HeaderAreaKey } from "./header-areas";
import type { NeedsYouItem, NeedsYouState } from "./header-menu-state";
import type { NeedsState } from "./needs-store";

export type NeedsYouKey = HeaderAreaKey;

/** The header area each Action Centre kind belongs to (where its page lives in the menu). */
const AREA_OF_KIND: Record<string, NeedsYouKey> = {
  briefing_unread: "operations",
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
  dish_gp_below_target: "fnb",
  prep_open: "fnb",
  refusal_review: "fnb",
  event_numbers_due: "events",
  event_sheet_unissued: "events",
  event_task_mine: "events",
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
  new_starter_checkin: "people",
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
  reg_assessment: "safety",
  reg_licence_due: "safety",
  mlaw_drill_due: "safety",
  room_not_ready: "rooms",
  room_out_of_order: "rooms",
  lost_item_due: "rooms",
  spa_consent_missing: "rooms",
  spa_consult_undecided: "rooms",
  spa_clash: "rooms",
  spa_unmapped_code: "rooms",
  spa_waitlist_match: "rooms",
  spa_online_request: "rooms",
};

const MAX_ITEMS = 4;

type Row = Pick<
  ActionItem,
  "kind" | "severity" | "title" | "detail" | "link" | "due_at" | "snoozed_until"
>;

/**
 * Up to four open Action Centre items for one header dropdown: critical or overdue first, then
 * by priority and due time. Snoozed items and kinds with no area are left out.
 */
export function itemsForArea(rows: readonly Row[], area: NeedsYouKey, now: number): NeedsYouItem[] {
  const isUrgent = (i: Row) =>
    i.severity === 1 || (DEADLINE_KINDS.has(i.kind) && lateBy(i.due_at, now) !== null);
  const due = (i: Row) => (i.due_at ? Date.parse(i.due_at) : Number.POSITIVE_INFINITY);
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

/** One dropdown's part of the shared read; a failure stays a failure, never "nothing needs you". */
export function sharedNeedsFor(state: NeedsState, area: NeedsYouKey): NeedsYouState {
  if (state.status === "failed") return { status: "error" };
  if (state.status !== "ready") return { status: "loading" };
  return { status: "ready", items: itemsForArea(state.items, area, state.at) };
}
