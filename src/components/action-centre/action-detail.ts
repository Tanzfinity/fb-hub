import type { getTranslations } from "next-intl/server";
import type { ActionItem } from "@/core/action-centre";
import { formatDate } from "@/core/time";

type T = Awaited<ReturnType<typeof getTranslations<"actionCentre">>>;

/** The parts of an item its line is written from. */
export type ActionLine = Pick<ActionItem, "kind" | "title" | "detail" | "due_at" | "owner_name">;

/** The second line for an item (counts and names worded for people). */
export function actionDetail(item: Pick<ActionLine, "kind" | "detail" | "due_at">, t: T) {
  if (item.kind === "timesheets_to_approve") {
    return t("timesheetsCount", { count: Number(item.detail) || 0 });
  }
  if (item.kind === "stock_low") {
    return t("stockLowCount", { count: Number(item.detail) || 0 });
  }
  if (item.kind === "stocktake_approval" || item.kind === "stocktake_open") {
    return t("stocktakeWhat", { category: item.detail || "everything" });
  }
  if (item.kind === "event_sheet_unissued") {
    return t("eventSheetWhat", { state: item.detail === "changed" ? "changed" : "new" });
  }
  if (item.kind === "event_numbers_due") {
    return t("eventNumbersWhere", { property: item.detail ?? "" });
  }
  if (item.kind === "event_enquiry_waiting") {
    return t("eventEnquiryWhere", { property: item.detail ?? "" });
  }
  if (item.kind === "event_invoice_overdue") {
    return t("eventInvoiceWhere", { property: item.detail ?? "" });
  }
  if (item.kind === "event_hold_due") {
    return t("eventHoldWhere", { property: item.detail ?? "" });
  }
  if (item.kind === "event_task_mine") {
    return t("eventTaskFor", { event: item.detail ?? "" });
  }
  if (item.kind === "haccp_change_recorded") {
    return t("haccpChangesCount", { count: Number(item.detail) || 0 });
  }
  if (item.kind === "haccp_no_plan") {
    return t("haccpNoPlanWhat");
  }
  if (item.kind === "haccp_review_due" || item.kind === "supplier_review_due") {
    return item.detail ? t("reviewBy", { date: formatDate(item.detail) }) : null;
  }
  if (item.kind === "supplier_document_expiring" && item.due_at) {
    return t("expiresOn", { title: item.detail ?? "", date: formatDate(item.due_at) });
  }
  return item.detail;
}
