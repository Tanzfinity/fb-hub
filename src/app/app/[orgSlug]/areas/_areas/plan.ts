import { AREA_SLUGS, type NavArea, type NavGroupKey } from "@/components/app-shell/nav-model";
import type { NavItem } from "@/components/app-shell/nav-link";

/**
 * What an area's dashboard holds (owner, 11/12/2026). Pure: the page passes in the menu entry,
 * which is already limited to what the person can open, so nothing here grants access.
 */

/** The dashboard's own cards; areas add some of the Overview's cards after them. */
export const AREA_OWN_CARDS = ["attention", "figures", "sections", "reports"] as const;
export type AreaOwnCard = (typeof AREA_OWN_CARDS)[number];

/** The Overview cards (registry keys) each area shows after its own (owner, 11/12/2026). */
export const AREA_OVERVIEW_CARDS: Partial<Record<NavGroupKey, readonly string[]>> = {
  // Briefing (owner, 12/12/2026): the day at a glance, today's plan and the Assistant.
  briefing: ["today_glance", "plan", "assistant"],
  operations: ["plan", "today_glance"],
  fnb: ["covers_forecast", "calendar"],
  people: ["calendar"],
  safety: ["food_safety", "checks_week", "health_areas"],
  intelligence: ["health", "health_areas", "assistant"],
};

/** Areas with a key figures row (see `figures.ts`). */
const FIGURE_AREAS: ReadonlySet<NavGroupKey> = new Set([
  "operations",
  "fnb",
  "people",
  "finance",
  "safety",
]);

/** Areas whose items appear in the Action Centre (every area but Intelligence today). */
const NO_ATTENTION: ReadonlySet<NavGroupKey> = new Set(["intelligence"]);

/** Cards drawn for a whole row: always full width, whatever the saved sizes say. */
export const ALWAYS_WIDE: readonly string[] = ["assistant"];

/** The dashboard's own cards start full width; the Overview's cards start half width. */
export const AREA_DEFAULT_WIDE: readonly string[] = [
  "attention",
  "figures",
  "sections",
  "reports",
  ...ALWAYS_WIDE,
];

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
  reg_assessment: "safety",
  reg_licence_due: "safety",
  mlaw_drill_due: "safety",
  allergen_review: "fnb",
  allergen_unapproved: "fnb",
  allergen_unread: "fnb",
  stock_low: "fnb",
  prep_open: "fnb",
  refusal_review: "fnb",
  stocktake_approval: "fnb",
  stocktake_open: "fnb",
  dish_gp_below_target: "fnb",
  event_numbers_due: "fnb",
  event_hold_due: "fnb",
  event_enquiry_waiting: "fnb",
  event_invoice_overdue: "fnb",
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
  new_starter_checkin: "people",
  starter_papers_unchecked: "people",
  letter_to_sign: "people",
  six_months_soon: "people",
  one_to_one_due: "people",
  bill_to_approve: "finance",
  bill_question: "finance",
  accounts_sign_in: "finance",
  bill_in_accounts: "finance",
  day_unsigned: "finance",
  maintenance_urgent: "maintenance",
  maintenance_overdue: "maintenance",
  maintenance_mine: "maintenance",
  service_due: "maintenance",
  warranty_expiring: "maintenance",
  briefing_unread: "briefing",
  room_not_ready: "rooms",
  room_out_of_order: "rooms",
  lost_item_due: "rooms",
  spa_consent_missing: "spa",
  spa_consult_undecided: "spa",
  spa_clash: "spa",
  spa_unmapped_code: "spa",
  spa_waitlist_match: "spa",
  spa_online_request: "spa",
};

/** The area an Action Centre item belongs to; kinds added later show under Operations. */
export function navAreaOf(kind: string): NavGroupKey {
  return NAV_AREA_OF[kind] ?? "operations";
}

/** The sections a person can open in the area, in menu order (the dashboard itself left out). */
export function areaSections(entry: NavArea): NavItem[] {
  return entry.kind === "group" ? entry.items : [entry.item];
}

/**
 * The cards an area's dashboard offers, in their default order: Needs attention, key figures
 * (only when at least one of its figures is open to the person), sections, then the
 * Overview's cards the person may see (`overviewCard` is the registry's own gate). Intelligence
 * also lists the reports the person can open.
 */
export function areaCards(
  area: NavGroupKey,
  open: { overviewCard: (key: string) => boolean; figures: boolean },
): { key: string }[] {
  const keys: string[] = NO_ATTENTION.has(area) ? [] : ["attention"];
  if (FIGURE_AREAS.has(area) && open.figures) keys.push("figures");
  keys.push("sections");
  const overview = (AREA_OVERVIEW_CARDS[area] ?? []).filter(open.overviewCard);
  if (area === "intelligence") {
    // Reports sit after the health cards and before the Assistant.
    const assistant = overview.filter((k) => k === "assistant");
    keys.push(...overview.filter((k) => k !== "assistant"), "reports", ...assistant);
  } else keys.push(...overview);
  return keys.map((key) => ({ key }));
}

/** The Action Centre's `?nav=` filter: an area that can have a dashboard, otherwise none. */
export function parseNavArea(value: unknown): NavGroupKey | null {
  return typeof value === "string" && Object.hasOwn(AREA_SLUGS, value)
    ? (value as NavGroupKey)
    : null;
}

/**
 * The header colour class an area dashboard is painted in (`.area-*` in globals.css). Maintenance
 * sits under Safety in the header, and Intelligence is the Reports area.
 */
const AREA_COLOUR: Partial<Record<NavGroupKey, string>> = {
  briefing: "briefing",
  operations: "operations",
  fnb: "fnb",
  rooms: "rooms",
  spa: "spa",
  people: "people",
  finance: "finance",
  safety: "safety",
  maintenance: "safety",
  intelligence: "reports",
};
export function areaColourClass(key: NavGroupKey): string {
  return `area-${AREA_COLOUR[key] ?? "operations"}`;
}
