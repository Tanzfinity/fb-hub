import { lateBy, type Late } from "./late-by";
/**
 * Action Centre helpers shared by the page, the overview widget and the staff
 * home. Pure functions (no database) so they can be unit-tested.
 */

export type ActionItem = {
  kind: string;
  base_severity: number;
  severity: number;
  escalated: boolean;
  title: string;
  detail: string;
  due_at: string | null;
  link: string;
  ref_id: string;
  location_id: string | null;
  owner_id: string | null;
  owner_name: string | null;
  snoozed_until: string | null;
  snooze_note: string | null;
};

/** Where a job is done on a page split into tabs; the database gives only the page's address. */
const TAB_OF: Record<string, string> = {
  certificate_expiring: "qualifications",
  qualification_missing: "qualifications",
  qualification_expired: "qualifications",
  new_starter_checkin: "onboarding",
  event_task_mine: "tasks",
  supplier_document_expiring: "documents",
};

/** An item's address, opening the tab that holds the job (kept if it already names one). */
export function itemLink({ kind, link }: Pick<ActionItem, "kind" | "link">): string {
  const tab = TAB_OF[kind];
  return tab && !/[?#]/.test(link) ? `${link}?tab=${tab}` : link;
}

export const ACTION_AREAS = ["food_safety", "rota", "work", "people"] as const;
export type ActionArea = (typeof ACTION_AREAS)[number];

const AREA_OF: Record<string, ActionArea> = {
  checklist_overdue: "food_safety",
  checklist_countersign: "food_safety",
  corrective_action: "food_safety",
  cleaning_missed: "food_safety",
  temperature_missing: "food_safety",
  haccp_no_plan: "food_safety",
  haccp_review_due: "food_safety",
  haccp_change_recorded: "food_safety",
  supplier_review_due: "food_safety",
  supplier_document_expiring: "food_safety",
  delivery_unapproved_supplier: "food_safety",
  allergen_review: "food_safety",
  allergen_unapproved: "food_safety",
  allergen_unread: "food_safety",
  clock_in_missing: "rota",
  open_shift_soon: "rota",
  leave_pending: "rota",
  claim_pending: "rota",
  swap_pending: "rota",
  availability_pending: "rota",
  timesheets_to_approve: "rota",
  task_overdue: "work",
  handover_unacknowledged: "work",
  incident_open: "work",
  certificate_expiring: "people",
  qualification_missing: "people",
  qualification_expired: "people",
  new_starter_checkin: "people",
  starter_papers_unchecked: "people",
  letter_to_sign: "people",
  six_months_soon: "people",
  one_to_one_due: "people",
  bill_to_approve: "work",
  bill_question: "work",
  accounts_sign_in: "work",
  bill_in_accounts: "work",
  day_unsigned: "work",
  sop_acknowledgement: "people",
  sop_review: "people",
  briefing_unread: "people",
  maintenance_urgent: "work",
  maintenance_overdue: "work",
  maintenance_mine: "work",
  service_due: "work",
  warranty_expiring: "work",
  audit_approval: "work",
  audit_action_overdue: "work",
  audit_action_mine: "work",
  audit_due: "work",
  stock_low: "work",
  prep_open: "work",
  refusal_review: "work",
  reg_assessment: "work",
  reg_licence_due: "work",
  mlaw_drill_due: "work",
  room_not_ready: "work",
  room_out_of_order: "work",
  lost_item_due: "work",
  spa_consent_missing: "work",
  spa_consult_undecided: "work",
  spa_clash: "work",
  spa_unmapped_code: "work",
  spa_waitlist_match: "work",
  spa_online_request: "work",
  stocktake_approval: "work",
  stocktake_open: "work",
  dish_gp_below_target: "work",
  event_numbers_due: "work",
  event_hold_due: "work",
  event_enquiry_waiting: "work",
  event_invoice_overdue: "work",
  event_sheet_unissued: "work",
  event_task_mine: "work",
};

/** The area an item belongs to (unknown kinds count as "work"). */
export function areaOf(kind: string): ActionArea {
  return AREA_OF[kind] ?? "work";
}

export function isActionArea(value: unknown): value is ActionArea {
  return typeof value === "string" && (ACTION_AREAS as readonly string[]).includes(value);
}

export type ActionFilter = {
  /** Only this property; items without a property always show. */
  locationId?: string | null;
  area?: ActionArea | null;
  /** Only items given to this person. */
  ownerId?: string | null;
};

/** Applies the page filters. Snoozed items are split out, not dropped. */
export function filterActionItems(items: ActionItem[], f: ActionFilter, now = Date.now()) {
  const shown = items.filter(
    (i) =>
      (!f.locationId || !i.location_id || i.location_id === f.locationId) &&
      (!f.area || areaOf(i.kind) === f.area) &&
      (!f.ownerId || i.owner_id === f.ownerId),
  );
  const snoozed = (i: ActionItem) => !!i.snoozed_until && Date.parse(i.snoozed_until) > now;
  return {
    open: shown.filter((i) => !snoozed(i)),
    snoozed: shown.filter(snoozed),
  };
}

/** Number of open (not snoozed) items in each area, for the filter chips. */
export function countByArea(items: ActionItem[], now = Date.now()): Record<ActionArea, number> {
  const counts = { food_safety: 0, rota: 0, work: 0, people: 0 } as Record<ActionArea, number>;
  for (const i of items) {
    if (i.snoozed_until && Date.parse(i.snoozed_until) > now) continue;
    counts[areaOf(i.kind)] += 1;
  }
  return counts;
}

/** Whole hours an item has been open (0 when it is not due yet). */
export function hoursOpen(dueAt: string | null, now = Date.now()): number {
  if (!dueAt) return 0;
  return Math.max(0, Math.floor((now - Date.parse(dueAt)) / 3_600_000));
}

/**
 * How an item row looks (the Overview's urgent treatment): critical or overdue rows are red,
 * important rows amber, the rest the accent. The pill gives the priority as a word; `late`
 * says how late an overdue item is. The words themselves come from the messages file.
 */
/**
 * Kinds whose `due_at` is a real deadline. For every other kind it is when the item started
 * (submitted, published, reported or created), so it is never shown as "late".
 */
export const DEADLINE_KINDS: ReadonlySet<string> = new Set([
  "spa_consent_missing",
  "spa_consult_undecided",
  "new_starter_checkin",
  "mlaw_drill_due",
  "checklist_overdue",
  "corrective_action",
  "task_overdue",
  "cleaning_missed",
  "temperature_missing",
  "clock_in_missing",
  "maintenance_overdue",
  "service_due",
  "audit_action_overdue",
  "audit_due",
  "event_numbers_due",
  "event_hold_due",
  "event_enquiry_waiting",
  "event_invoice_overdue",
  "haccp_review_due",
  "supplier_review_due",
  "supplier_document_expiring",
]);

export function actionRowView(
  item: Pick<ActionItem, "kind" | "severity" | "due_at">,
  now: number,
): {
  tone: "danger" | "warning" | "accent";
  pill: "critical" | "warning" | "neutral";
  late: Late | null;
} {
  const late = DEADLINE_KINDS.has(item.kind) ? lateBy(item.due_at, now) : null;
  const pill = item.severity === 1 ? "critical" : item.severity === 2 ? "warning" : "neutral";
  const tone = item.severity === 1 || late ? "danger" : item.severity === 2 ? "warning" : "accent";
  return { tone, pill, late };
}
