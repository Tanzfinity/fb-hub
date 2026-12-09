import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { toCsv } from "@/modules/reporting/report";

/**
 * One person's whole leave and unavailability request history as CSV, managers' internal
 * notes included, for answering a subject access request (owner decision 09/12/2026). The
 * database function checks the caller (people.manage over this person, never themself) and
 * records the download in the audit log (who, whom, how many rows; never the contents) in
 * the same transaction that reads the rows, so nothing leaves without a trace.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orgSlug: string; membershipId: string }> },
) {
  const { orgSlug, membershipId } = await params;
  const ws = await getWorkspace(orgSlug);
  if (
    !can(ws, "people.manage") ||
    !uuidSchema.safeParse(membershipId).success ||
    membershipId === ws.membershipId
  ) {
    return new Response(null, { status: 404 });
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("leave_request_history_export", {
    p_org: ws.organisation.id,
    p_membership: membershipId,
  });
  if (error) return new Response(null, { status: error.code === "42501" ? 404 : 503 });
  const t = await getTranslations("settings.people.requestHistory");
  const tw = await getTranslations("rota.weekdays");
  const yes = t("yes");
  const rows = (data ?? []).map((r) => [
    t(`kinds.${r.request_kind}`),
    r.leave_type,
    r.weekday === null ? null : tw(String(r.weekday)),
    formatDate(r.starts_on) || null,
    formatDate(r.ends_on) || null,
    r.start_time?.slice(0, 5) ?? null,
    r.end_time?.slice(0, 5) ?? null,
    r.status,
    r.note,
    r.decision_note,
    r.internal_note,
    formatDateTime(r.requested_at),
    r.event,
    r.event_at ? formatDateTime(r.event_at) : null,
    r.event_by,
    r.event_note,
    r.event_internal ? yes : null,
  ]);
  const csv = toCsv([
    [
      t("csv.kind"),
      t("csv.type"),
      t("csv.weekday"),
      t("csv.from"),
      t("csv.to"),
      t("csv.start"),
      t("csv.end"),
      t("csv.status"),
      t("csv.note"),
      t("csv.decisionNote"),
      t("csv.internalNote"),
      t("csv.requestedAt"),
      t("csv.event"),
      t("csv.eventAt"),
      t("csv.eventBy"),
      t("csv.eventNote"),
      t("csv.eventInternal"),
    ],
    ...rows,
  ]);
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="request-history-${londonToday()}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
