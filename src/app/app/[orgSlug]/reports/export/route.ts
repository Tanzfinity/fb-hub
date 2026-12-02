import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { resolvePeriod, toCsv, type Report } from "@/modules/reporting/report";

/**
 * CSV download of the report on screen. Same checks as the page: signed in,
 * member of the workspace, Reports switched on, reports.view; the database
 * function applies the person's own property and department access again.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("reporting") || !can(ws, "reports.view")) {
    return new Response(null, { status: 404 });
  }
  const t = await getTranslations("reports.csv");
  const sp = request.nextUrl.searchParams;
  const all = sp.get("scope") === "all";
  const { current } = await getCurrentProperty(ws);
  const since = isoToLondonLocal(ws.organisation.created_at).slice(0, 10);
  const { from, to } = resolvePeriod(
    {
      period: sp.get("period") ?? undefined,
      from: sp.get("from") ?? undefined,
      to: sp.get("to") ?? undefined,
    },
    londonToday(),
    since,
  );

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("report_operations", {
    p_organisation_id: ws.organisation.id,
    p_from: from,
    p_to: to,
    p_location_id: all ? null : (current?.id ?? null),
  });
  if (error || !data) return new Response(null, { status: 500 });
  const r = data as Report;

  const rows: (string | number | null)[][] = [
    [t("organisation"), ws.organisation.name],
    [t("property"), all ? t("allProperties") : (current?.name ?? "")],
    [t("period"), `${formatDate(from)} – ${formatDate(to)}`],
    [],
    [t("measure"), t("value")],
    [t("checklistsDue"), r.checklists.due],
    [t("checklistsCompleted"), r.checklists.completed],
    [t("checklistsOnTime"), r.checklists.on_time],
    [t("temperatureReadings"), r.temperatures.readings],
    [t("temperatureOutOfRange"), r.temperatures.out_of_range],
    [t("correctiveOpened"), r.corrective_actions.opened],
    [t("correctiveResolved"), r.corrective_actions.resolved],
    [t("correctiveMedianHours"), r.corrective_actions.median_hours_to_resolve],
    [t("tasksCreated"), r.tasks.created],
    [t("tasksCompleted"), r.tasks.completed],
    [t("tasksOnTime"), r.tasks.completed_on_time],
    [t("tasksOverdueNow"), r.tasks.overdue_now],
    [t("issuesReported"), r.issues.reported],
    [t("issuesResolved"), r.issues.resolved],
    [t("issuesMedianHours"), r.issues.median_hours_to_resolve],
    [t("handoversSubmitted"), r.handovers.submitted],
    [t("handoversAcknowledged"), r.handovers.acknowledged],
    [t("handoversMedianMinutes"), r.handovers.median_minutes_to_acknowledge],
    [t("briefingsPublished"), r.briefings.published],
    [t("briefingReads"), r.briefings.acknowledgements],
    [],
    [t("date"), t("checklistsDue"), t("checklistsCompleted")],
    ...r.checklists.daily.map((d) => [formatDate(d.date), d.due, d.completed]),
  ];

  const filename = `fb-hub-report-${from}-to-${to}.csv`;
  // UTF-8 BOM so Excel shows £, accents and dashes correctly.
  return new Response(`﻿${toCsv(rows)}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
