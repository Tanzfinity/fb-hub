import type { getTranslations } from "next-intl/server";
import { formatDate, formatDateTime, isoToLondonLocal } from "@/core/time";
import { actionDetail, type ActionLine } from "./action-detail";

type T = Awaited<ReturnType<typeof getTranslations<"actionCentre">>>;

/** The words a date can carry (`actionCentre.when.*`). */
type WhenKey =
  | "due"
  | "expires"
  | "ends"
  | "keepUntil"
  | "holdEnds"
  | "checkIn"
  | "shiftStarted"
  | "starts"
  | "eventStarts"
  | "appointment"
  | "requested"
  | "sent"
  | "completed"
  | "published"
  | "approved"
  | "reported"
  | "recorded"
  | "refused"
  | "added"
  | "changed"
  | "since"
  | "started"
  | "oldest";

/**
 * What each kind's `due_at` is, as the database fills it in. `day` leaves out the time where only
 * the date was chosen; `null` leaves the date out (it is today's, or the line already has it).
 */
const WHEN: Record<string, { say: WhenKey; day?: true } | null> = {
  checklist_overdue: { say: "due" },
  corrective_action: { say: "due" },
  task_overdue: { say: "due" },
  temperature_missing: { say: "due" },
  cleaning_missed: { say: "due", day: true },
  maintenance_overdue: { say: "due", day: true },
  service_due: { say: "due", day: true },
  audit_action_overdue: { say: "due", day: true },
  audit_action_mine: { say: "due", day: true },
  audit_due: { say: "due", day: true },
  new_starter_checkin: { say: "due", day: true },
  starter_papers_unchecked: { say: "due", day: true },
  mlaw_drill_due: { say: "due", day: true },
  reg_licence_due: { say: "due", day: true },
  event_numbers_due: { say: "due", day: true },
  event_task_mine: { say: "due", day: true },
  event_invoice_overdue: { say: "due", day: true },
  event_enquiry_waiting: { say: "due" },
  prep_open: { say: "due" },
  certificate_expiring: { say: "expires", day: true },
  qualification_expired: { say: "expires", day: true },
  warranty_expiring: { say: "ends", day: true },
  lost_item_due: { say: "keepUntil", day: true },
  event_hold_due: { say: "holdEnds", day: true },
  room_not_ready: { say: "checkIn" },
  clock_in_missing: { say: "shiftStarted" },
  open_shift_soon: { say: "starts" },
  event_sheet_unissued: { say: "eventStarts" },
  spa_consent_missing: { say: "appointment" },
  spa_consult_undecided: { say: "appointment" },
  spa_clash: { say: "appointment" },
  spa_unmapped_code: { say: "appointment" },
  spa_waitlist_match: { say: "appointment" },
  spa_online_request: { say: "appointment" },
  leave_pending: { say: "requested" },
  claim_pending: { say: "requested" },
  swap_pending: { say: "requested" },
  availability_pending: { say: "requested" },
  sop_review: { say: "sent" },
  audit_approval: { say: "sent" },
  stocktake_approval: { say: "sent" },
  handover_unacknowledged: { say: "sent" },
  letter_to_sign: { say: "sent" },
  six_months_soon: null,
  one_to_one_due: null,
  bill_to_approve: null,
  bill_question: null,
  accounts_sign_in: null,
  bill_in_accounts: null,
  day_unsigned: null,
  checklist_countersign: { say: "completed" },
  sop_acknowledgement: { say: "published" },
  briefing_unread: { say: "published" },
  allergen_unread: { say: "approved" },
  incident_open: { say: "reported" },
  delivery_unapproved_supplier: { say: "recorded" },
  refusal_review: { say: "refused" },
  allergen_review: { say: "since" },
  allergen_unapproved: { say: "added" },
  reg_assessment: { say: "added" },
  haccp_change_recorded: { say: "changed" },
  stocktake_open: { say: "started" },
  timesheets_to_approve: { say: "oldest", day: true },
  dish_gp_below_target: null,
  qualification_missing: null,
  stock_low: null,
  haccp_no_plan: null,
  haccp_review_due: null,
  supplier_review_due: null,
  supplier_document_expiring: null,
};

const MINUTE = 60_000;
const DAY = 86_400_000;
const isMidnight = (iso: string) => isoToLondonLocal(iso).endsWith("T00:00");
const REFUSALS = [
  "no_id",
  "id_not_accepted",
  "appeared_underage",
  "intoxicated",
  "proxy_purchase",
  "behaviour",
  "other",
] as const;

/** An item's date with the word that says what it is: "Due 24/12/2026, 22:00". */
export function actionWhen({ kind, due_at }: Pick<ActionLine, "kind" | "due_at">, t: T) {
  if (!due_at) return null;
  // The repair's own day when it has one (always midnight), otherwise when it was reported.
  if (kind === "maintenance_urgent" || kind === "maintenance_mine")
    return isMidnight(due_at)
      ? t("when.due", { when: formatDate(due_at) })
      : t("when.reported", { when: formatDateTime(due_at) });
  // The list gives the moment it had been out of order for a whole day.
  if (kind === "room_out_of_order")
    return t("when.since", {
      when: formatDateTime(new Date(Date.parse(due_at) - DAY).toISOString()),
    });
  // The list gives the midnight after the last day it could be done.
  const at =
    kind === "cleaning_missed" ? new Date(Date.parse(due_at) - MINUTE).toISOString() : due_at;
  const rule = WHEN[kind];
  if (rule === null) return null;
  if (!rule) return formatDateTime(at);
  return t(`when.${rule.say}`, { when: rule.day ? formatDate(at) : formatDateTime(at) });
}

/** The item's own line with every number, code and date named. */
export function actionWhat(
  item: Pick<ActionLine, "kind" | "detail" | "due_at">,
  t: T,
): string | null {
  const { kind, detail } = item;
  if (kind === "prep_open") return t("prepCount", { count: Number(detail) || 0 });
  if (kind === "leave_pending" && detail) return t("leaveFor", { dates: detail });
  if (kind === "refusal_review") {
    const reason = REFUSALS.find((r) => r === detail);
    return reason ? t(`refusals.${reason}`) : null;
  }
  return actionDetail(item, t) || null;
}
