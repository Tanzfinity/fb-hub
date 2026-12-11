import type { NavArea, NavGroupKey } from "@/components/app-shell/nav-model";
import type { NavItem } from "@/components/app-shell/nav-link";

/**
 * What an area's dashboard holds (owner, 11/12/2026). Pure: the page passes in the menu entry,
 * which is already limited to what the person can open, so nothing here grants access.
 */

export const AREA_CARD_KEYS = ["attention", "sections"] as const;
export type AreaCardKey = (typeof AREA_CARD_KEYS)[number];

/** Both cards start full width; people can make either half width. */
export const AREA_DEFAULT_WIDE: readonly AreaCardKey[] = ["attention", "sections"];

/** Each area keeps its own saved layout. */
export function areaSurface(key: NavGroupKey): string {
  return `page:area/${key}`;
}

/** Action Centre kinds by the area whose sections deal with them. */
const NAV_AREA_OF: Record<string, NavGroupKey> = {
  checklist_overdue: "operations",
  checklist_countersign: "operations",
  task_overdue: "operations",
  handover_unacknowledged: "operations",
  incident_open: "operations",
  sop_acknowledgement: "operations",
  sop_review: "operations",
  corrective_action: "safety",
  cleaning_missed: "safety",
  temperature_missing: "safety",
  haccp_no_plan: "safety",
  haccp_review_due: "safety",
  haccp_change_recorded: "safety",
  supplier_review_due: "safety",
  supplier_document_expiring: "safety",
  delivery_unapproved_supplier: "safety",
  audit_approval: "safety",
  audit_action_overdue: "safety",
  audit_action_mine: "safety",
  audit_due: "safety",
  allergen_review: "fnb",
  allergen_unapproved: "fnb",
  allergen_unread: "fnb",
  stock_low: "fnb",
  stocktake_approval: "fnb",
  stocktake_open: "fnb",
  event_numbers_due: "fnb",
  event_sheet_unissued: "fnb",
  event_task_mine: "fnb",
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
  maintenance_urgent: "maintenance",
  maintenance_overdue: "maintenance",
  maintenance_mine: "maintenance",
  service_due: "maintenance",
  warranty_expiring: "maintenance",
  briefing_unread: "briefing",
};

/** The area an Action Centre item belongs to; kinds added later show under Operations. */
export function navAreaOf(kind: string): NavGroupKey {
  return NAV_AREA_OF[kind] ?? "operations";
}

/** The sections a person can open in the area, in menu order (the dashboard itself left out). */
export function areaSections(entry: NavArea): NavItem[] {
  return entry.kind === "group" ? entry.items : [entry.item];
}

/** The cards the dashboard offers (Phase 2 adds figures and cards chosen per area). */
export function areaCards(): { key: AreaCardKey }[] {
  return AREA_CARD_KEYS.map((key) => ({ key }));
}
