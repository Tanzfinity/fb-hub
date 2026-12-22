import "server-only";
import { getTranslations } from "next-intl/server";
import type { Finding, ReportFile } from "@/lib/report-file/model";
import { formatDate } from "@/core/time";
import { ALLERGEN_KEYS } from "@/modules/allergens/constants";
import { loadApprovedChart } from "@/modules/allergens/data";
import { matrixCell } from "@/modules/allergens/format";
import { reportBase, type BuildContext } from "./context";

/**
 * The approved allergen chart as it stands now (approved versions only). Red: dishes whose
 * recipe changed since approval and need review. Never certifies a dish as safe.
 */
export async function buildAllergens(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.allergens");
  const a = await getTranslations("allergens");
  const { rows, failed } = await loadApprovedChart(ctx.ws);
  if (failed) throw new Error("allergens report failed");
  const kind = (k: string) => a(`kinds.${k}`);
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const review = rows.filter((r) => r.needsReview).length;
  const findings: Finding[] = [{ text: t("findDishes", { count: rows.length }) }];
  if (review) findings.push({ text: t("findReview", { count: review }), problem: true });
  else if (rows.length) findings.push({ text: t("findNoReview") });
  return {
    ...(await reportBase(ctx, {
      title: t("title"),
      about: t("about"),
      usesPeriod: false,
      usesProperty: false,
      glossary: [
        [a("statuses.contains"), t("g.contains")],
        [a("statuses.may_contain"), t("g.mayContain")],
        [a("status.needsReview"), t("g.review")],
        [t("g.checkTerm"), a("checkBody")],
      ],
    })),
    findings,
    figures: [
      { label: t("fig.dishes"), value: String(rows.length) },
      { label: t("fig.review"), value: String(review), problem: review > 0 },
    ],
    sections: [
      {
        heading: t("tableHeading"),
        columns: [
          { label: a("chart.dish"), width: 3 },
          { label: a("fields.category"), width: 2 },
          { label: a("chart.versionColumn"), kind: "number" },
          { label: a("chart.approvedOn") },
          { label: a("chart.approvedByColumn"), width: 2 },
          { label: a("chart.reviewColumn") },
          ...ALLERGEN_KEYS.map((k) => ({ label: cap(a(`names.${k}`)) })),
        ],
        rows: rows.map((r) => [
          r.name,
          r.category ?? "",
          r.versionNo,
          formatDate(r.approvedAt),
          r.approvedByName,
          r.needsReview ? a("status.needsReview") : "",
          ...ALLERGEN_KEYS.map((k) => {
            const cell = matrixCell(r.allergens, k);
            if (!cell) return "";
            const label =
              cell.status === "contains" ? a("statuses.contains") : a("statuses.may_contain");
            return cell.kinds.length ? `${label} (${cell.kinds.map(kind).join(", ")})` : label;
          }),
        ]),
        problems: rows.map((r) => (r.needsReview ? [0, 5] : undefined)),
        empty: t("empty"),
      },
    ],
    problemCount: review,
  };
}
