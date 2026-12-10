import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { formatDate, londonToday } from "@/core/time";
import { can, getWorkspace } from "@/core/tenancy";
import { exportNotRecorded, logExport } from "@/core/export-audit";
import { createClient } from "@/lib/supabase/server";
import { toCsv } from "@/modules/reporting/report";
import {
  DATE_RE,
  defaultPeriod,
  hours,
  loadPayroll,
  loadPayrollChecks,
} from "@/modules/hr/payroll";

/** CSV for the payroll provider: approved hours and estimated gross pay per person. Logged. */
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
  const logged = await logExport(ws, "payroll", {
    from,
    to,
    locationId: loc,
    format: "csv",
    rows: rows.length,
  });
  if (!logged) return exportNotRecorded();
  const t = await getTranslations("hr.payroll");
  const csv = toCsv([
    [t("csvPeriod"), `${formatDate(from)} – ${formatDate(to)}`],
    [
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
    ],
    ...rows.map((r) => [
      r.payrollId ?? "",
      r.name,
      r.payType ?? "",
      r.contractedHours ?? "",
      hours(r.rotaMinutes),
      hours(r.paidMinutes),
      hours(r.trainingMinutes),
      hours(r.leaveMinutes),
      r.ratePence ? (r.ratePence / 100).toFixed(2) : "",
      r.payType === "hourly" ? (r.grossPence / 100).toFixed(2) : "",
      r.payType === "hourly" ? (r.trainingPence / 100).toFixed(2) : "",
      r.payType === "hourly" ? (r.leavePence / 100).toFixed(2) : "",
      r.payType === "hourly" ? ((r.grossPence + r.leavePence) / 100).toFixed(2) : "",
      t(`basis.${r.holidayBasis}`),
      r.rolledUpPence ? (r.rolledUpPence / 100).toFixed(2) : "",
      r.sickDays || "",
      r.sickDays ? r.sspDays : "",
      r.sspEstimatePence !== null ? (r.sspEstimatePence / 100).toFixed(2) : "",
      r.salaryPeriodPence ? (r.salaryPeriodPence / 100).toFixed(2) : "",
      r.holidayRatePence !== null ? (r.holidayRatePence / 100).toFixed(2) : "",
      r.holidayRatePence !== null ? r.holidayWeeks : "",
      r.holidayRatePence !== null ? (r.holidayPence / 100).toFixed(2) : "",
    ]),
  ]);
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="payroll-${from}-to-${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
