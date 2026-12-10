import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { formatDate, londonToday } from "@/core/time";
import { can, getWorkspace } from "@/core/tenancy";
import { deliverReport, formatOr400, reportLabels } from "@/core/report-download";
import { sectionFrom } from "@/lib/report-file/model";
import { exportNotRecorded, logExport } from "@/core/export-audit";
import { toCsv } from "@/modules/reporting/report";
import { complianceCsvRows, parseComplianceFilter } from "@/modules/staff/competency";
import { loadCompliance } from "@/modules/staff/competency-data";

/**
 * CSV of the qualification compliance matrix with the page's filters: one line per person and
 * required qualification. Recorded in the audit log (who, when, how many rows; never the
 * contents) before anything is sent; the rows are only the people RLS lets the caller see.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("staff") || !can(ws, "staff.view")) {
    return new Response(null, { status: 404 });
  }
  const format = formatOr400(request.nextUrl.searchParams.get("format"));
  if (format instanceof Response) return format;
  const f = parseComplianceFilter(Object.fromEntries(request.nextUrl.searchParams));
  const data = await loadCompliance(ws, f);
  if (data.error) return new Response(null, { status: 503 });
  const t = await getTranslations("competency");
  const rows = complianceCsvRows(data.matrix, (s) => t(`status.${s}`), formatDate);
  const header = [
    t("csv.person"),
    t("csv.role"),
    t("csv.qualification"),
    t("csv.status"),
    t("csv.expiresOn"),
  ];
  if (format !== "csv") {
    const tf = await getTranslations("reportFile");
    return deliverReport(
      ws,
      "competency",
      { locationId: f.locationId },
      {
        title: tf("titles.competency"),
        business: ws.organisation.name,
        meta: [],
        sections: [
          sectionFrom([header, ...rows], {}, { widths: { 0: 2, 2: 3 }, empty: tf("noRows") }),
        ],
        generatedAt: new Date(),
        labels: await reportLabels(),
      },
      format,
      `qualification-compliance-${londonToday()}`,
    );
  }
  const logged = await logExport(ws, "competency", {
    locationId: f.locationId,
    format: "csv",
    rows: rows.length,
  });
  if (!logged) return exportNotRecorded();
  const csv = toCsv([header, ...rows]);
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="qualification-compliance-${londonToday()}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
