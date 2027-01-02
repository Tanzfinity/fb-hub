import type { getTranslations } from "next-intl/server";
import { DEADLINE_KINDS, type ActionItem } from "@/core/action-centre";
import { formatLate, lateBy } from "@/core/late-by";
import { workGroupOf } from "@/core/my-work";
import { isoToLondonLocal, londonToday } from "@/core/time";
import { actionDetail } from "./action-detail";

/** next-intl's typed keys cannot follow a kind that is only known at run time. */
type Say = (key: string, values?: Record<string, string | number>) => string;
type Words<N extends "work" | "actionCentre" | "common"> = Awaited<
  ReturnType<typeof getTranslations<N>>
>;
export type WorkLineWords = {
  t: Words<"work">;
  ta: Words<"actionCentre">;
  tc: Words<"common">;
};

export type WorkLine = {
  title: string;
  /** The quiet second line. */
  sub: string;
  /** The word on the right: how late, how long is left, or what is wanted. */
  word: string;
  /** Red: late, expired or urgent. The word always says why. */
  alert: boolean;
};

/** Kinds whose title is only a person, a place or a name, so the line says what it is. */
const NAMED: ReadonlySet<string> = new Set([
  "allergen_review",
  "allergen_unapproved",
  "allergen_unread",
  "audit_approval",
  "audit_due",
  "availability_pending",
  "briefing_unread",
  "checklist_countersign",
  "claim_pending",
  "clock_in_missing",
  "delivery_unapproved_supplier",
  "dish_gp_below_target",
  "event_hold_due",
  "event_enquiry_waiting",
  "event_invoice_overdue",
  "event_numbers_due",
  "event_sheet_unissued",
  "handover_unacknowledged",
  "haccp_change_recorded",
  "haccp_no_plan",
  "haccp_review_due",
  "leave_pending",
  "lost_item_due",
  "open_shift_soon",
  "prep_open",
  "refusal_review",
  "reg_assessment",
  "reg_licence_due",
  "service_due",
  "sop_acknowledgement",
  "sop_review",
  "spa_clash",
  "spa_consent_missing",
  "spa_consult_undecided",
  "spa_online_request",
  "spa_unmapped_code",
  "spa_waitlist_match",
  "stock_low",
  "stocktake_approval",
  "stocktake_open",
  "supplier_document_expiring",
  "supplier_review_due",
  "swap_pending",
  "timesheets_to_approve",
  "warranty_expiring",
]);

/** Kinds whose detail is a code or a bare number that means nothing on its own. */
const CODED: ReadonlySet<string> = new Set(["prep_open", "refusal_review"]);

/** Kinds with a date ahead that says how long is left, beside the real deadlines. */
const DATED: ReadonlySet<string> = new Set([
  "certificate_expiring",
  "reg_licence_due",
  "warranty_expiring",
  "lost_item_due",
  "starter_papers_unchecked",
]);

/** A type's name inside a sentence; all capitals, such as TOIL, stay as they are. */
const withType = (dates: string, type: string) =>
  `${dates}, ${/^.[A-Z]/.test(type) ? type : type[0].toLowerCase() + type.slice(1)}`;

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);
const isoOf = (uk: string) => uk.split("/").reverse().join("-");
const UK_DATE = /\d{2}\/\d{2}\/\d{4}/g;

/**
 * One piece of work in the words of the owner's picture (design 2026-12-23, sections 5 and 6):
 * a title, a quiet line, and one word on the right. Home and My work both use it.
 */
export function workLine(
  item: ActionItem,
  now: number,
  { t, ta, tc }: WorkLineWords,
  /** The leave type, for a leave request: "29/12/2026, time off in lieu". */
  leaveType?: string | null,
): WorkLine {
  const { kind } = item;
  const title = NAMED.has(kind) ? (t as Say)(`titles.${kind}`, { title: item.title }) : item.title;
  const detail =
    (CODED.has(kind) ? null : actionDetail(item, ta)?.replace(" – ", ` ${t("to")} `)) ||
    (ta as Say)(`kinds.${kind}`);
  const sub = kind === "leave_pending" && leaveType ? withType(detail, leaveType) : detail;
  const line = (word: string, alert = false): WorkLine => ({ title, sub, word, alert });

  if (kind === "leave_pending") {
    const dates = item.detail?.match(UK_DATE);
    if (dates) {
      const n = daysBetween(isoOf(dates[0]), isoOf(dates[dates.length - 1])) + 1;
      return line(t("days", { n }));
    }
  }
  if (kind === "qualification_expired") return line(t("expired"), true);
  if (kind === "qualification_missing") return line(t("missing"));

  if (item.due_at && (DEADLINE_KINDS.has(kind) || DATED.has(kind))) {
    const left = daysBetween(
      londonToday(new Date(now)),
      isoToLondonLocal(item.due_at).slice(0, 10),
    );
    // These run to the end of their day, so on the day itself they are due, not late.
    if (DATED.has(kind) && left < 0)
      return kind === "lost_item_due" ? line(t("pastDate")) : line(t("expired"), true);
    const late = DATED.has(kind) ? null : lateBy(item.due_at, now);
    if (late) return line(formatLate(late, tc), true);
    return line(left <= 0 ? t("today") : t("daysLeft", { n: left }));
  }
  if (item.severity === 1) {
    // For these `due_at` is when it began.
    if (!item.due_at || Date.parse(item.due_at) > now) return line(t("urgent"), true);
    const began = isoToLondonLocal(item.due_at);
    const today = began.slice(0, 10) === londonToday(new Date(now));
    const since = today ? began.slice(11, 16) : began.slice(5, 10).split("-").reverse().join("/");
    return line(t("since", { since }), true);
  }
  if (kind === "sop_review") return line(t("new"));
  return line(workGroupOf(kind) === "approve" ? t("toDecide") : t("toDo"));
}
