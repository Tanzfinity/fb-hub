import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { chosenColumnsExporter, columnsLeftOut } from "@/core/integrations/payroll/columns";
import { formatDate, londonToday } from "@/core/time";
import { can, getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { exportNotRecorded, logExport } from "@/core/export-audit";
import { deliverReport, formatOr400, reportLabels } from "@/core/report-download";
import { sectionFrom } from "@/lib/report-file/model";
import { createClient } from "@/lib/supabase/server";
import { toCsv } from "@/modules/reporting/report";
import type { PayLayout } from "@/modules/hr/pay-run";
import { DATE_RE, defaultPeriod, loadPayroll, loadPayrollChecks } from "@/modules/hr/payroll";
import { payrollCells, payrollColumns, payrollTotals } from "@/modules/hr/payroll-file";
import { payrollRow, type PayrollRow } from "@/modules/hr/payroll-row";

type KeptFile = {
  from: string;
  to: string;
  location_id: string | null;
  rows: Parameters<typeof payrollRow>[0][];
};

/**
 * For the payroll provider (CSV, Excel or PDF): approved hours and estimated gross pay per person. Logged.
 * `file` gives a payroll file that was made and kept, with its bonuses and tips; `columns=own` in the business's own
 * columns. Without `file` it is the hours of a period as they are now (Reports), never with bonuses or tips.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (
    !ws.enabledModules.has("hr_pay") ||
    !can(ws, "pay.manage") ||
    !twoStepOk(ws) ||
    (!ws.enabledModules.has("time_attendance") && !request.nextUrl.searchParams.has("file"))
  ) {
    return new Response(null, { status: 404 });
  }
  const sp = request.nextUrl.searchParams;
  const format = formatOr400(sp.get("format"));
  if (format instanceof Response) return format;
  const supabase = await createClient();
  const file = sp.get("file");
  const own = sp.get("columns") === "own";
  let from: string;
  let to: string;
  let loc: string | null;
  let rows: PayrollRow[];
  let layout: PayLayout = null;
  if (file) {
    if (own) {
      if (format !== "csv") return new Response(null, { status: 400 });
      // Read and checked before the file counts as downloaded.
      const [l, kept] = await Promise.all([
        supabase.rpc("pay_file_layout", { p_org: ws.organisation.id }),
        supabase.rpc("pay_run", { p_id: file }),
      ]);
      if (l.error || kept.error) return new Response(null, { status: 400 });
      layout = l.data as unknown as PayLayout;
      const totals = payrollTotals((kept.data as unknown as KeptFile).rows.map(payrollRow));
      // Bonuses or tips would be missing from the file without a word.
      if (!layout || columnsLeftOut(layout.columns, totals).length)
        return new Response(null, { status: 409 });
    }
    const { data, error } = await supabase.rpc("pay_run_file", { p_id: file });
    if (error) return new Response(null, { status: error.code === "P0001" ? 409 : 404 });
    const kept = data as unknown as KeptFile;
    ({ from, to, location_id: loc } = kept);
    rows = kept.rows.map(payrollRow);
  } else {
    const def = defaultPeriod(londonToday());
    from = DATE_RE.test(sp.get("from") ?? "") ? sp.get("from")! : def.from;
    to = DATE_RE.test(sp.get("to") ?? "") ? sp.get("to")! : def.to;
    loc = sp.get("location") || null;
    // Nothing is exported while anything blocks it (still clocked in, not approved, no pay rate).
    const checks = await loadPayrollChecks(supabase, ws, from, to, loc);
    if (checks.error) return new Response(null, { status: 400 });
    if (checks.checks.some((c) => c.severity === "block"))
      return new Response(null, { status: 409 });
    const now = await loadPayroll(supabase, ws, from, to, loc);
    if (now.error) return new Response(null, { status: 400 });
    rows = now.rows;
  }
  const t = await getTranslations("hr.payroll");
  const columns = payrollColumns(rows);
  const header = columns.map((c) => t(c.label as "csvName"));
  const table = (csv: boolean) =>
    rows.map((r) => {
      const cells = payrollCells(r, csv, (b) => t(`basis.${b}`));
      return columns.map((c) => cells[c.key] ?? null);
    });
  const period = `${formatDate(from)} – ${formatDate(to)}`;
  if (format !== "csv") {
    const tf = await getTranslations("reportFile");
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
            Object.fromEntries(columns.flatMap((c, i) => (c.kind ? [[i, c.kind]] : []))),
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
  const csv = layout
    ? chosenColumnsExporter(layout.columns).render(
        rows.map((r) => ({
          ...payrollCells(r, true, (b) => t(`basis.${b}`)),
          period_from: formatDate(from),
          period_to: formatDate(to),
        })),
      )
    : `\uFEFF${toCsv([[t("csvPeriod"), period], header, ...table(true)])}`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="payroll-${from}-to-${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
