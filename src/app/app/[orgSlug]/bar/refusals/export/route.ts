import { propertyLimits } from "@/core/property-limits";
import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { uuidSchema } from "@/core/schemas";
import { displayName, listFormerPeople, listPeople, listTeam } from "@/core/people";
import { formatDateTime, londonToday } from "@/core/time";
import { can, getWorkspace } from "@/core/tenancy";
import { exportNotRecorded, logExport } from "@/core/export-audit";
import { toCsv } from "@/modules/reporting/report";
import type { Refusal } from "@/modules/fnb/data";
import { memberName } from "@/modules/fnb/rules";

/**
 * CSV of one property's refusals log (every refusal ever recorded). Viewers of the log
 * only. Recorded in the audit log (who, when, how many rows; never the contents) before anything
 * is sent.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("daily_operations") || !can(ws, "fnb.refusals_view")) {
    return new Response(null, { status: 404 });
  }
  const location = uuidSchema.safeParse(request.nextUrl.searchParams.get("location"));
  if (!location.success) return new Response(null, { status: 400 });

  // Another department's log is refused, not sent as a file with only the caller's own entries.
  if (!(await propertyLimits(ws)).covers("refusals", location.data))
    return new Response(null, { status: 403 });

  const supabase = await createClient();
  const [{ data, error }, active, team, former] = await Promise.all([
    fetchAll<Refusal>((a, b) =>
      supabase
        .from("fnb_refusals")
        .select("*")
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", location.data)
        .order("occurred_at", { ascending: false })
        .order("id")
        .range(a, b),
    ),
    listPeople(ws),
    listTeam(ws),
    listFormerPeople(ws),
  ]);
  if (error || !data) return new Response(null, { status: 503 });

  const people = [...active, ...former];
  const t = await getTranslations("fnb.refusals");
  const header = [
    t("csv.occurred"),
    t("csv.area"),
    t("csv.product"),
    t("csv.reason"),
    t("csv.idType"),
    t("csv.description"),
    t("csv.recordedBy"),
    t("csv.witness"),
    t("csv.reviewedBy"),
    t("csv.reviewedAt"),
  ];
  const rows = data.map((r) => [
    formatDateTime(r.occurred_at),
    t(`areas.${r.area}`),
    t(`products.${r.product}`),
    t(`reasons.${r.reason}`),
    r.id_type_seen ? t(`idTypes.${r.id_type_seen}`) : t("noId"),
    r.description ?? "",
    displayName(people, r.recorded_by),
    memberName([...team, ...former], r.witness_id),
    displayName(people, r.reviewed_by),
    r.reviewed_at ? formatDateTime(r.reviewed_at) : "",
  ]);
  const logged = await logExport(ws, "refusals", {
    locationId: location.data,
    format: "csv",
    rows: rows.length,
  });
  if (!logged) return exportNotRecorded();
  return new Response(`﻿${toCsv([header, ...rows])}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="refusals-log-${londonToday()}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
