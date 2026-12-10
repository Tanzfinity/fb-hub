import ExcelJS from "exceljs";
import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { can, getWorkspace } from "@/core/tenancy";
import { exportNotRecorded, logExport } from "@/core/export-audit";
import { getCurrentProperty } from "@/core/properties";
import { deliverReport, formatOr400, reportLabels } from "@/core/report-download";
import { sectionFrom } from "@/lib/report-file/model";
import { addDays, formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { toCsv } from "@/modules/reporting/report";
import { loadRotaWeek } from "@/modules/rota/data";
import { parseWeek } from "@/modules/rota/week";
import { workedHours } from "@/modules/rota/working-time";

/**
 * One week's rota at the current property as CSV, or as an Excel workbook
 * (?format=xlsx: a list sheet that can be imported again, and a grid sheet of
 * people by day). Same checks as the rota page for managers; RLS applies again.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("rota") || !can(ws, "rota.manage")) {
    return new Response(null, { status: 404 });
  }
  const { current } = await getCurrentProperty(ws);
  if (!current) return new Response(null, { status: 404 });
  const format = formatOr400(request.nextUrl.searchParams.get("format"));
  if (format instanceof Response) return format;
  const t = await getTranslations("rota.csv");
  const monday = parseWeek(request.nextUrl.searchParams.get("week") ?? undefined, londonToday());
  const data = await loadRotaWeek(ws, current.id, monday);
  const name = new Map(data.people.map((p) => [p.membershipId, p.name]));
  const dept = new Map(data.departments.map((d) => [d.id, d.name]));
  const local = (iso: string) => isoToLondonLocal(iso);
  const rows: (string | number | null)[][] = [
    [
      t("date"),
      t("person"),
      t("start"),
      t("end"),
      t("break"),
      t("hours"),
      t("department"),
      t("role"),
      t("status"),
      t("notes"),
    ],
    ...data.shifts.map((s) => [
      formatDate(local(s.starts_at).slice(0, 10)),
      s.membership_id ? (name.get(s.membership_id) ?? "") : t("open"),
      local(s.starts_at).slice(11, 16),
      local(s.ends_at).slice(11, 16),
      s.break_minutes,
      Math.round(
        workedHours({ startsAt: s.starts_at, endsAt: s.ends_at, breakMinutes: s.break_minutes }) *
          100,
      ) / 100,
      s.department_id ? (dept.get(s.department_id) ?? "") : "",
      s.role_label ?? "",
      s.status === "draft" ? t("draft") : t("published"),
      s.notes ?? "",
    ]),
  ];
  const stem = `rota-${current.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${monday}`;
  if (format === "pdf") {
    const tf = await getTranslations("reportFile");
    return deliverReport(
      ws,
      "rota",
      { week: monday, locationId: current.id },
      {
        title: tf("titles.rota"),
        business: ws.organisation.name,
        meta: [
          [tf("property"), current.name],
          [tf("week"), formatDate(monday)],
        ],
        sections: [
          sectionFrom(
            rows,
            { 4: "number", 5: "number" },
            { widths: { 1: 2, 6: 2, 7: 2, 9: 3 }, empty: tf("noRows") },
          ),
        ],
        generatedAt: new Date(),
        labels: await reportLabels(),
      },
      format,
      stem,
    );
  }
  // Excel keeps its own two-sheet workbook (a list that can be imported again, and a grid).
  const xlsx = format === "xlsx";
  const logged = await logExport(ws, "rota", {
    week: monday,
    locationId: current.id,
    format: xlsx ? "xlsx" : "csv",
    rows: data.shifts.length,
  });
  if (!logged) return exportNotRecorded();
  if (xlsx) {
    const book = new ExcelJS.Workbook();
    book.creator = "Taventra Hub";
    const list = book.addWorksheet(t("sheetList"), { views: [{ state: "frozen", ySplit: 1 }] });
    // Every cell is written as plain text or a number, never as a formula.
    list.addRows(rows);
    list.getRow(1).font = { bold: true };
    list.columns.forEach((c, i) => {
      c.width = [12, 24, 8, 8, 8, 8, 18, 18, 12, 30][i] ?? 14;
    });

    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    const grid = book.addWorksheet(t("sheetGrid"), {
      views: [{ state: "frozen", xSplit: 1, ySplit: 1 }],
    });
    grid.addRow([t("person"), ...days.map((d) => formatDate(d)), t("hours")]);
    const people = [
      ...data.people.map((p) => ({ id: p.membershipId as string | null, name: p.name })),
      { id: null, name: t("open") },
    ];
    for (const p of people) {
      const mine = data.shifts.filter((s) => s.membership_id === p.id);
      if (p.id === null && !mine.length) continue;
      const total = mine.reduce(
        (h, s) =>
          h +
          workedHours({ startsAt: s.starts_at, endsAt: s.ends_at, breakMinutes: s.break_minutes }),
        0,
      );
      grid.addRow([
        p.name,
        ...days.map((d) =>
          mine
            .filter((s) => local(s.starts_at).slice(0, 10) === d)
            .map((s) => `${local(s.starts_at).slice(11, 16)}–${local(s.ends_at).slice(11, 16)}`)
            .join("\n"),
        ),
        Math.round(total * 100) / 100,
      ]);
    }
    grid.getRow(1).font = { bold: true };
    grid.columns.forEach((c, i) => {
      c.width = i === 0 ? 24 : 14;
      c.alignment = { wrapText: true, vertical: "top" };
    });
    const buffer = await book.xlsx.writeBuffer();
    return new Response(buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${stem}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  }
  const file = `${stem}.csv`;
  return new Response(`﻿${toCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
