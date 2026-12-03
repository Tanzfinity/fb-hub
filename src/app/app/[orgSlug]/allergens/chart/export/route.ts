import { getTranslations } from "next-intl/server";
import { getWorkspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { ALLERGEN_KEYS } from "@/modules/allergens/constants";
import { loadApprovedChart } from "@/modules/allergens/data";
import { matrixCell } from "@/modules/allergens/format";
import { toCsv } from "@/modules/reporting/report";

/** CSV of the approved allergen chart (approved versions only). */
export async function GET(_: Request, { params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("allergens")) return new Response(null, { status: 404 });
  const t = await getTranslations("allergens");
  const rows = await loadApprovedChart(ws);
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
  const file = `allergen-chart-${ws.organisation.slug}.csv`;
  return new Response(`﻿${toCsv(csv)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
