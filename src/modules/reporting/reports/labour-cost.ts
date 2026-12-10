import "server-only";
import { getTranslations } from "next-intl/server";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import type { CostRow, RateChangeRow } from "@/core/workforce-report-file";
import { createClient } from "@/lib/supabase/server";
import type { Cell, Finding, ReportFile } from "@/lib/report-file/model";
import { reportBase, type BuildContext } from "./context";

const h = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

/**
 * Labour cost by property and department, and pay rate changes in the period.
 * Red: time entries that could not be costed (no pay rate), so the cost is understated.
 */
export async function buildLabourCost(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.labourCost");
  const tl = await getTranslations("reportFile.labour");
  const tf = await getTranslations("reportFile");
  const { ws, scope } = ctx;
  const org = ws.organisation.id;
  const supabase = await createClient();
  const [cost, changes, departments] = await Promise.all([
    supabase.rpc("labour_cost_breakdown", { p_org: org, p_from: scope.from, p_to: scope.to }),
    supabase.rpc("pay_rate_changes", { p_org: org, p_from: scope.from, p_to: scope.to }),
    supabase.from("departments").select("id, name").eq("organisation_id", org),
  ]);
  if (cost.error || changes.error || departments.error)
    throw new Error("labour cost report failed");
  const place = new Map(scope.locations.map((l) => [l.id, l.name]));
  const dept = new Map((departments.data ?? []).map((d) => [d.id, d.name]));
  const rows = ((cost.data ?? []) as CostRow[])
    .filter((r) => place.has(r.location_id))
    .sort(
      (a, b) =>
        (place.get(a.location_id) ?? "").localeCompare(place.get(b.location_id) ?? "", "en-GB") ||
        (a.department_id ? (dept.get(a.department_id) ?? "") : "").localeCompare(
          b.department_id ? (dept.get(b.department_id) ?? "") : "",
          "en-GB",
        ),
    );
  const rates = (changes.data ?? []) as RateChangeRow[];
  const sum = (k: keyof CostRow) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);
  const minutes = sum("worked_minutes");
  const pence = sum("cost_pence");
  const uncosted = sum("uncosted_entries");
  const findings: Finding[] = [
    { text: t("findCost", { cost: formatPence(pence), hours: h(minutes) }) },
  ];
  if (minutes > 0)
    findings.push({
      text: t("findAverage", { rate: formatPence(Math.round(pence / (minutes / 60))) }),
    });
  if (uncosted) findings.push({ text: t("findUncosted", { count: uncosted }), problem: true });
  findings.push({ text: t("findRates", { count: rates.length }) });
  const body: Cell[][] = rows.map((r) => [
    place.get(r.location_id) ?? "",
    r.department_id ? (dept.get(r.department_id) ?? "") : tl("noDepartment"),
    h(r.worked_minutes),
    Number(r.cost_pence),
    h(r.training_minutes),
    Number(r.training_pence),
    r.uncosted_entries,
  ]);
  return {
    ...(await reportBase(ctx, {
      title: t("title"),
      about: t("about"),
      glossary: [
        [tl("cost"), t("g.cost")],
        [tl("uncosted"), t("g.uncosted")],
        [tl("trainingCost"), t("g.training")],
        [t("g.estimateTerm"), tf("payFootnote")],
      ],
    })),
    findings,
    figures: [
      { label: tl("cost"), value: formatPence(pence) },
      { label: tl("hours"), value: h(minutes).toLocaleString("en-GB") },
      { label: tl("uncosted"), value: String(uncosted), problem: uncosted > 0 },
      { label: t("fig.rates"), value: String(rates.length) },
    ],
    sections: [
      {
        heading: tl("costTitle"),
        empty: tl("none"),
        columns: [
          { label: tl("property"), width: 2 },
          { label: tl("department"), width: 2 },
          { label: tl("hours"), kind: "number" },
          { label: tl("cost"), kind: "pence" },
          { label: tl("trainingHours"), kind: "number" },
          { label: tl("trainingCost"), kind: "pence" },
          { label: tl("uncosted"), kind: "number" },
        ],
        rows: body,
        problems: rows.map((r) => (r.uncosted_entries > 0 ? [0, 1, 6] : undefined)),
        total: [
          t("total"),
          "",
          h(minutes),
          pence,
          h(sum("training_minutes")),
          sum("training_pence"),
          uncosted,
        ],
        totalProblems: uncosted ? [6] : [],
      },
      {
        heading: tl("changesTitle"),
        empty: tl("none"),
        columns: [
          { label: tl("person"), width: 2 },
          { label: tl("payType") },
          { label: tl("previous"), kind: "pence" },
          { label: tl("newRate"), kind: "pence" },
          { label: tl("effective") },
          { label: tl("note"), width: 2 },
        ],
        rows: rates.map((r) => [
          r.full_name,
          tl(r.pay_type as never),
          r.previous_pence,
          r.amount_pence,
          formatDate(r.effective_from),
          r.note ?? "",
        ]),
      },
    ],
    footnote: tf("payFootnote"),
    problemCount: uncosted,
  };
}
