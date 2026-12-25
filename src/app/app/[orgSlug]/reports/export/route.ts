import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace } from "@/core/tenancy";
import { exportNotRecorded, logExport } from "@/core/export-audit";
import { deliverReport, formatOr400, reportLabels } from "@/core/report-download";
import { sectionFrom } from "@/lib/report-file/model";
import { getCurrentProperty } from "@/core/properties";
import { formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { resolvePeriod, toCsv, type Report } from "@/modules/reporting/report";
import { sumFoodSafety, type FoodSafetyRow } from "@/modules/reporting/insights";

/**
 * Download of the report on screen (?format=csv|xlsx|pdf), recorded in the audit log. Same checks as the page: signed in,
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
  const sp = request.nextUrl.searchParams;
  const format = formatOr400(sp.get("format"));
  if (format instanceof Response) return format;
  const t = await getTranslations("reports.csv");
  const all = sp.get("scope") === "all";
  const { current, properties } = await getCurrentProperty(ws);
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
  const locationId = all ? null : (current?.id ?? null);
  const showFood = ws.enabledModules.has("food_safety");
  const [{ data, error }, food] = await Promise.all([
    supabase.rpc("report_operations", {
      p_organisation_id: ws.organisation.id,
      p_from: from,
      p_to: to,
      p_location_id: locationId,
    }),
    showFood
      ? supabase.rpc("report_food_safety", {
          p_org: ws.organisation.id,
          p_from: from,
          p_to: to,
          p_location: locationId,
        })
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (error || !data || food.error) return new Response(null, { status: 500 });
  const r = data as Report;
  // Same properties as the page shows (the SQL applies access to every figure).
  const visibleIds = new Set(properties.map((p) => p.id));
  const fs = food.data
    ? sumFoodSafety((food.data as FoodSafetyRow[]).filter((x) => visibleIds.has(x.location_id)))
    : null;

  type Row = (string | number | null)[];
  const meta: [string, string][] = [
    [t("organisation"), ws.organisation.name],
    [t("property"), all ? t("allProperties") : (current?.name ?? "")],
    [t("period"), `${formatDate(from)} – ${formatDate(to)}`],
  ];
  const measures: Row[] = [
    [t("measure"), t("value")],
    [t("checklistsDue"), r.checklists.due],
    [t("checklistsCompleted"), r.checklists.completed],
    [t("checklistsOnTime"), r.checklists.on_time],
    [t("checklistTemperatureReadings"), r.temperatures.readings],
    [t("checklistTemperatureOutOfRange"), r.temperatures.out_of_range],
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
    ...(fs
      ? [
          [t("fsReadings"), fs.readings],
          [t("fsOutOfRange"), fs.out_of_range],
          [t("fsEquipmentDays"), fs.equipment_days],
          [t("fsEquipmentDaysLogged"), fs.equipment_days_logged],
          [t("fsCleaningDue"), fs.cleaning_due],
          [t("fsCleaningDone"), fs.cleaning_done],
          [t("fsCleaningLate"), fs.cleaning_late],
          [t("fsCleaningMissed"), fs.cleaning_missed],
          [t("fsDeliveries"), fs.deliveries],
          [t("fsDeliveriesRejected"), fs.deliveries_rejected],
          [t("fsDeliveriesWithIssue"), fs.deliveries_with_issue],
          [t("fsIncidents"), fs.incidents],
          [t("fsIncidentsOpen"), fs.incidents_open],
          [t("fsActionsOpened"), fs.actions_opened],
          [t("fsActionsResolved"), fs.actions_resolved],
        ]
      : []),
  ];
  const daily: Row[] = [
    [t("date"), t("checklistsDue"), t("checklistsCompleted")],
    ...r.checklists.daily.map((d) => [formatDate(d.date), d.due, d.completed]),
  ];
  const detail = { from, to, locationId };
  const stem = `taventra-hub-report-${from}-to-${to}`;

  if (format !== "csv") {
    const tf = await getTranslations("reportFile");
    return deliverReport(
      ws,
      "operations",
      detail,
      {
        title: tf("titles.operations"),
        business: ws.organisation.name,
        meta: meta.slice(1),
        sections: [
          sectionFrom(measures, { 1: "number" }, { widths: { 0: 3 } }),
          sectionFrom(
            daily,
            { 1: "number", 2: "number" },
            { heading: tf("titles.dailyChecklists") },
          ),
        ],
        generatedAt: new Date(),
        labels: await reportLabels(),
      },
      format,
      stem,
    );
  }

  const rows: Row[] = [...meta, [], ...measures, [], ...daily];
  const logged = await logExport(ws, "operations", {
    ...detail,
    format: "csv",
    rows: measures.length - 1 + daily.length - 1,
  });
  if (!logged) return exportNotRecorded();

  const filename = `${stem}.csv`;
  // UTF-8 BOM so Excel shows £, accents and dashes correctly.
  return new Response(`﻿${toCsv(rows)}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
