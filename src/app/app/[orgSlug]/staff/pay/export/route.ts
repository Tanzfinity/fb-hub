import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { formatDate, londonToday } from "@/core/time";
import { can, getWorkspace } from "@/core/tenancy";
import { exportNotRecorded, logExport } from "@/core/export-audit";
import { deliverReport, formatOr400, reportLabels } from "@/core/report-download";
import { sectionFrom, type ColumnKind } from "@/lib/report-file/model";
import { createClient } from "@/lib/supabase/server";
import { toCsv } from "@/modules/reporting/report";
import {
  DATE_RE,
  defaultPeriod,
  hours,
  loadPayroll,
  loadPayrollChecks,
} from "@/modules/hr/payroll";

/** For the payroll provider (CSV, Excel or PDF): approved hours and estimated gross pay per person. Logged. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (
    !ws.enabledModules.has("hr_pay") ||
    !ws.enabledModules.has("time_attendance") ||
    !can(ws, "pay.manage") ||
    ws.user.aal !== "aal2"
  ) {
    return new Response(null, { status: 404 });
  }
  const sp = request.nextUrl.searchParams;
  const format = formatOr400(sp.get("format"));
  if (format instanceof Response) return format;
  const def = defaultPeriod(londonToday());
  const from = DATE_RE.test(sp.get("from") ?? "") ? sp.get("from")! : def.from;
  const to = DATE_RE.test(sp.get("to") ?? "") ? sp.get("to")! : def.to;
  const loc = sp.get("location") || null;
  const supabase = await createClient();
  // Nothing is exported while anything blocks it (still clocked in, not approved, no pay rate).
  const checks = await loadPayrollChecks(supabase, ws, from, to, loc);
  if (checks.error) return new Response(null, { status: 400 });
  if (checks.checks.some((c) => c.severity === "block")) return new Response(null, { status: 409 });
  const { rows, error } = await loadPayroll(supabase, ws, from, to, loc);
  if (error) return new Response(null, { status: 400 });
  const t = await getTranslations("hr.payroll");
  type Cell = string | number | null;
  const header = [
    t("payrollId"),
    t("csvName"),
    t("csvPayType"),
    t("contracted"),
    t("rotaHours"),
    t("hours"),
    t("trainingHours"),
    t("leaveHours"),
    t("csvRate"),
    t("csvWorkedGross"),
    t("csvTrainingGross"),
    t("csvLeaveGross"),
    t("csvGross"),
    t("csvHolidayBasis"),
    t("csvRolledUp"),
    t("csvSickDays"),
    t("csvSspDays"),
    t("csvSsp"),
    t("csvSalaryPeriod"),
    t("csvHolidayRate"),
    t("csvHolidayWeeks"),
    t("csvHolidayPay"),
  ];
  // CSV keeps money as plain pounds ("12.34") for payroll imports; Excel and PDF get pence.
  const table = (csv: boolean): Cell[][] => {
    const m = (pence: number): Cell => (csv ? (pence / 100).toFixed(2) : pence);
    const none: Cell = csv ? "" : null;
    return rows.map((r) => [
      r.payrollId ?? "",
      r.name,
      r.payType ?? "",
      r.contractedHours ?? none,
      hours(r.rotaMinutes),
      hours(r.paidMinutes),
      hours(r.trainingMinutes),
      hours(r.leaveMinutes),
      r.ratePence ? m(r.ratePence) : none,
      r.payType === "hourly" ? m(r.grossPence) : none,
      r.payType === "hourly" ? m(r.trainingPence) : none,
      r.payType === "hourly" ? m(r.leavePence) : none,
      r.payType === "hourly" ? m(r.grossPence + r.leavePence) : none,
      t(`basis.${r.holidayBasis}`),
      r.rolledUpPence ? m(r.rolledUpPence) : none,
      r.sickDays || none,
      r.sickDays ? r.sspDays : none,
      r.sspEstimatePence !== null ? m(r.sspEstimatePence) : none,
      r.salaryPeriodPence ? m(r.salaryPeriodPence) : none,
      r.holidayRatePence !== null ? m(r.holidayRatePence) : none,
      r.holidayRatePence !== null ? r.holidayWeeks : none,
      r.holidayRatePence !== null ? m(r.holidayPence) : none,
    ]);
  };
  const period = `${formatDate(from)} – ${formatDate(to)}`;
  if (format !== "csv") {
    const tf = await getTranslations("reportFile");
    const n: ColumnKind = "number";
    const gbp: ColumnKind = "pence";
    return deliverReport(
      ws,
      "payroll",
      { from, to, locationId: loc },
      {
        title: tf("titles.payroll"),
        business: ws.organisation.name,
        meta: [[tf("period"), period]],
        sections: [
          sectionFrom(
            [header, ...table(false)],
            {
              3: n,
              4: n,
              5: n,
              6: n,
              7: n,
              8: gbp,
              9: gbp,
              10: gbp,
              11: gbp,
              12: gbp,
              14: gbp,
              15: n,
              16: n,
              17: gbp,
              18: gbp,
              19: gbp,
              20: n,
              21: gbp,
            },
            { widths: { 1: 2.5 }, empty: tf("noRows") },
          ),
        ],
        footnote: tf("payFootnote"),
        generatedAt: new Date(),
        labels: await reportLabels(),
      },
      format,
      `payroll-${from}-to-${to}`,
    );
  }
  const logged = await logExport(ws, "payroll", {
    from,
    to,
    locationId: loc,
    format: "csv",
    rows: rows.length,
  });
  if (!logged) return exportNotRecorded();
  const csv = toCsv([[t("csvPeriod"), period], header, ...table(true)]);
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="payroll-${from}-to-${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
