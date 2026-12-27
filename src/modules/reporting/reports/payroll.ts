import "server-only";
import { getTranslations } from "next-intl/server";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import type { Cell, Finding, ReportFile } from "@/lib/report-file/model";
import { hours, loadPayroll, loadPayrollChecks, type PayrollCheck } from "@/modules/hr/payroll";
import { reportBase, type BuildContext } from "./context";

/**
 * Approved hours and estimated gross pay per person, with the payroll checks written out.
 * Red: everything the checks find (still clocked in, not approved, no pay rate, below the
 * minimum wage, short breaks, worked without a shift…) and the people they concern.
 * Needs pay.manage and an aal2 session (checked by the registry and again by RLS).
 */
export async function buildPayroll(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.payroll");
  const p = await getTranslations("hr.payroll");
  const h = await getTranslations("hr");
  const tf = await getTranslations("reportFile");
  const { ws, scope } = ctx;
  const loc = scope.location === "all" ? null : (scope.locations[0]?.id ?? null);
  const supabase = await createClient();
  const [pay, checks] = await Promise.all([
    loadPayroll(supabase, ws, scope.from, scope.to, loc),
    loadPayrollChecks(supabase, ws, scope.from, scope.to, loc),
  ]);
  if (pay.error || checks.error) throw new Error("payroll report failed");
  // The checks' words are shared with the Pay page, beside "payroll" and not inside it.
  const tc = h as unknown as (k: string, v?: Record<string, string | number>) => string;
  const checkText = (c: PayrollCheck) =>
    tc(`checks.${c.key}`, {
      n: c.detail ?? 0,
      date: c.date ? formatDate(c.date) : "",
      minutes: c.detail === null ? "" : `${c.detail > 0 ? "+" : "−"}${Math.abs(c.detail)}`,
      minimum: c.detail === null ? "" : formatPence(c.detail),
    });
  const list = [...checks.checks].sort(
    (a, b) =>
      (a.severity === "block" ? 0 : 1) - (b.severity === "block" ? 0 : 1) ||
      a.name.localeCompare(b.name, "en-GB") ||
      (a.date ?? "").localeCompare(b.date ?? ""),
  );
  const flagged = new Set(list.map((c) => c.membershipId));
  const blocks = list.filter((c) => c.severity === "block").length;
  const warns = list.length - blocks;
  const rows = pay.rows;
  const hourly = (r: (typeof rows)[number], v: number): Cell => (r.payType === "hourly" ? v : null);
  const body: Cell[][] = rows.map((r) => [
    r.payrollId ?? "",
    r.name,
    r.payType ?? "",
    r.contractedHours,
    hours(r.rotaMinutes),
    hours(r.paidMinutes),
    hours(r.trainingMinutes),
    hours(r.leaveMinutes),
    r.ratePence || null,
    hourly(r, r.grossPence + r.leavePence),
    r.salaryPeriodPence || null,
    r.holidayRatePence !== null ? r.holidayPence : null,
    r.sspEstimatePence,
  ]);
  const sumP = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
  const paidMinutes = sumP((r) => r.paidMinutes);
  const gross = sumP(
    (r) => (r.payType === "hourly" ? r.grossPence + r.leavePence : 0) + (r.salaryPeriodPence || 0),
  );
  const findings: Finding[] = [
    {
      text: t("findPeople", {
        count: rows.length,
        hours: hours(paidMinutes),
        gross: formatPence(gross),
      }),
    },
  ];
  if (blocks) findings.push({ text: t("findBlocks", { count: blocks }), problem: true });
  if (warns) findings.push({ text: t("findWarns", { count: warns }), problem: true });
  if (!list.length) findings.push({ text: t("findNone") });
  return {
    ...(await reportBase(ctx, {
      title: t("title"),
      about: t("about"),
      glossary: [
        [t("g.mustFixTerm"), t("g.mustFix")],
        [t("g.checkTerm"), t("g.check")],
        [p("hours"), t("g.paid")],
        [t("colGross"), t("g.gross")],
        [t("g.estimateTerm"), tf("payFootnote")],
      ],
    })),
    findings,
    figures: [
      { label: t("fig.people"), value: String(rows.length) },
      { label: t("fig.hours"), value: hours(paidMinutes).toLocaleString("en-GB") },
      { label: t("fig.gross"), value: formatPence(gross) },
      { label: t("fig.toFix"), value: String(blocks), problem: blocks > 0 },
    ],
    sections: [
      {
        heading: t("secChecks"),
        columns: [
          { label: t("colPerson"), width: 2 },
          { label: t("colDate") },
          { label: t("colCheck"), width: 4 },
          { label: t("colSeverity"), width: 1.4 },
        ],
        rows: list.map((c) => [
          c.name,
          c.date ? formatDate(c.date) : "",
          checkText(c),
          c.severity === "block" ? t("mustFix") : t("check"),
        ]),
        problems: list.map(() => [0, 2, 3]),
        empty: t("noChecks"),
      },
      {
        heading: t("secPay"),
        columns: [
          { label: p("payrollId") },
          { label: p("csvName"), width: 2.5 },
          { label: p("csvPayType") },
          { label: p("contracted"), kind: "number" },
          { label: p("rotaHours"), kind: "number" },
          { label: p("hours"), kind: "number" },
          { label: p("trainingHours"), kind: "number" },
          { label: p("leaveHours"), kind: "number" },
          { label: p("csvRate"), kind: "pence" },
          { label: t("colGross"), kind: "pence" },
          { label: p("csvSalaryPeriod"), kind: "pence" },
          { label: p("csvHolidayPay"), kind: "pence" },
          { label: p("csvSsp"), kind: "pence" },
        ],
        rows: body,
        problems: rows.map((r) => (flagged.has(r.membershipId) ? [1] : undefined)),
        total: [
          t("total", { count: rows.length }),
          "",
          "",
          null,
          hours(sumP((r) => r.rotaMinutes)),
          hours(paidMinutes),
          hours(sumP((r) => r.trainingMinutes)),
          hours(sumP((r) => r.leaveMinutes)),
          null,
          sumP((r) => (r.payType === "hourly" ? r.grossPence + r.leavePence : 0)),
          sumP((r) => r.salaryPeriodPence || 0),
          sumP((r) => (r.holidayRatePence !== null ? r.holidayPence : 0)),
          sumP((r) => r.sspEstimatePence ?? 0),
        ],
        empty: tf("noRows"),
      },
    ],
    footnote: tf("payFootnote"),
    problemCount: list.length,
  };
}
