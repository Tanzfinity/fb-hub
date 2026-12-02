import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { formatDate, londonToday } from "@/core/time";
import { can, getWorkspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { toCsv } from "@/modules/reporting/report";
import { DATE_RE, defaultPeriod, hours, loadPayroll } from "@/modules/hr/payroll";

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
  const { rows, error } = await loadPayroll(supabase, ws, from, to, loc);
  if (error) return new Response(null, { status: 400 });
  const t = await getTranslations("hr.payroll");
  const csv = toCsv([
    [t("csvPeriod"), `${formatDate(from)} – ${formatDate(to)}`],
    [
      t("payrollId"),
      t("csvName"),
      t("csvPayType"),
      t("hours"),
      t("csvRate"),
      t("csvGross"),
      t("unapproved"),
    ],
    ...rows.map((r) => [
      r.payrollId ?? "",
      r.name,
      r.payType ?? "",
      hours(r.paidMinutes),
      r.ratePence ? (r.ratePence / 100).toFixed(2) : "",
      r.payType === "hourly" ? (r.grossPence / 100).toFixed(2) : "",
      r.unapproved,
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
