import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { can, getWorkspace } from "@/core/tenancy";
import { exportNotRecorded, logExport } from "@/core/export-audit";
import { getCurrentProperty } from "@/core/properties";
import { deliverReport, formatOr400, reportLabels } from "@/core/report-download";
import { sectionFrom } from "@/lib/report-file/model";
import { formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { toCsv } from "@/modules/reporting/report";
import { parseWeek } from "@/modules/rota/week";
import { loadTimesheetWeek } from "@/modules/time/data";

/** A week's timesheets at the current property (CSV, Excel or PDF), for payroll preparation. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("time_attendance") || !can(ws, "time.manage")) {
    return new Response(null, { status: 404 });
  }
  const { current } = await getCurrentProperty(ws);
  if (!current) return new Response(null, { status: 404 });
  const format = formatOr400(request.nextUrl.searchParams.get("format"));
  if (format instanceof Response) return format;
  const t = await getTranslations("time.csv");
  const tf = await getTranslations("time.flags");
  const monday = parseWeek(request.nextUrl.searchParams.get("week") ?? undefined, londonToday());
  const data = await loadTimesheetWeek(ws, current.id, monday);
  // Never hand payroll a file with time missing from it.
  if (data.failed.time || data.failed.shifts) return new Response(null, { status: 503 });
  const local = (iso: string | null | undefined) => (iso ? isoToLondonLocal(iso) : "");
  const rows: (string | number | null)[][] = [
    [
      t("date"),
      t("person"),
      t("rotaStart"),
      t("rotaEnd"),
      t("clockIn"),
      t("clockOut"),
      t("break"),
      t("paidHours"),
      t("statusLabel"),
      t("flags"),
      t("note"),
    ],
    ...data.rows.map((r) => [
      formatDate(local(r.entry.clockInAt).slice(0, 10)),
      data.names.get(r.entry.membershipId) ?? "",
      local(r.shift?.startsAt).slice(11, 16),
      local(r.shift?.endsAt).slice(11, 16),
      local(r.entry.clockInAt).slice(11, 16),
      local(r.entry.clockOutAt).slice(11, 16),
      r.breakMinutes,
      Math.round((r.paidMinutes / 60) * 100) / 100,
      t(`status.${r.entry.status}`),
      r.flags
        .map((f) =>
          f.kind === "outside"
            ? f.metres === null
              ? tf("outsideUnknown")
              : tf("outside", {
                  distance:
                    f.metres >= 1000 ? `${(f.metres / 1000).toFixed(1)} km` : `${f.metres} m`,
                })
            : "minutes" in f
              ? tf(f.kind, { minutes: f.minutes })
              : tf(f.kind),
        )
        .join("; "),
      r.entry.managerNote ?? "",
    ]),
  ];
  if (format !== "csv") {
    const tf = await getTranslations("reportFile");
    return deliverReport(
      ws,
      "timesheets",
      { week: monday, locationId: current.id },
      {
        title: tf("titles.timesheets"),
        business: ws.organisation.name,
        meta: [
          [tf("property"), current.name],
          [tf("week"), formatDate(monday)],
        ],
        sections: [
          sectionFrom(
            rows,
            { 6: "number", 7: "number" },
            { widths: { 1: 2, 9: 3, 10: 2 }, empty: tf("noRows") },
          ),
        ],
        generatedAt: new Date(),
        labels: await reportLabels(),
      },
      format,
      `timesheets-${current.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${monday}`,
    );
  }
  const logged = await logExport(ws, "timesheets", {
    week: monday,
    locationId: current.id,
    format: "csv",
    rows: data.rows.length,
  });
  if (!logged) return exportNotRecorded();
  const file = `timesheets-${current.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${monday}.csv`;
  return new Response(`﻿${toCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
