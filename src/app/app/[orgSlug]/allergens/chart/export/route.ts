import { getTranslations } from "next-intl/server";
import { exportNotRecorded, logExport } from "@/core/export-audit";
import { deliverReport, formatOr400, reportLabels } from "@/core/report-download";
import { sectionFrom } from "@/lib/report-file/model";
import { getWorkspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { ALLERGEN_KEYS } from "@/modules/allergens/constants";
import { loadApprovedChart } from "@/modules/allergens/data";
import { matrixCell } from "@/modules/allergens/format";
import { toCsv } from "@/modules/reporting/report";

/** The approved allergen chart (approved versions only) as CSV, Excel or PDF; every download is logged. */
export async function GET(request: Request, { params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("allergens")) return new Response(null, { status: 404 });
  const format = formatOr400(new URL(request.url).searchParams.get("format"));
  if (format instanceof Response) return format;
  const t = await getTranslations("allergens");
  const { rows, failed } = await loadApprovedChart(ws);
  if (failed) return new Response(null, { status: 503 });
  const kind = (k: string) => t(`kinds.${k}`);
  const csv: (string | number | null)[][] = [
    [
      t("chart.dish"),
      t("fields.category"),
      t("chart.versionColumn"),
      t("chart.approvedOn"),
      t("chart.approvedByColumn"),
      t("chart.reviewColumn"),
      ...ALLERGEN_KEYS.map((k) => t(`names.${k}`)),
    ],
    ...rows.map((r) => [
      r.name,
      r.category ?? "",
      r.versionNo,
      formatDate(r.approvedAt),
      r.approvedByName,
      r.needsReview ? t("status.needsReview") : "",
      ...ALLERGEN_KEYS.map((k) => {
        const cell = matrixCell(r.allergens, k);
        if (!cell) return "";
        const label =
          cell.status === "contains" ? t("statuses.contains") : t("statuses.may_contain");
        return cell.kinds.length ? `${label} (${cell.kinds.map(kind).join(", ")})` : label;
      }),
    ]),
    [],
    [t("checkBody")],
  ];
  const stem = `allergen-chart-${ws.organisation.slug}`;
  if (format !== "csv") {
    const tf = await getTranslations("reportFile");
    return deliverReport(
      ws,
      "allergens",
      {},
      {
        title: tf("titles.allergens"),
        business: ws.organisation.name,
        meta: [],
        sections: [
          sectionFrom(
            csv.slice(0, rows.length + 1),
            { 2: "number" },
            { widths: { 0: 3, 1: 2, 4: 2 } },
          ),
        ],
        footnote: t("checkBody"),
        generatedAt: new Date(),
        labels: await reportLabels(),
      },
      format,
      stem,
    );
  }
  if (!(await logExport(ws, "allergens", { format: "csv", rows: rows.length }))) {
    return exportNotRecorded();
  }
  const file = `${stem}.csv`;
  return new Response(`﻿${toCsv(csv)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
