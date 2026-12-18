import "server-only";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import type { Finding, ReportFile } from "@/lib/report-file/model";
import type { BuildContext } from "./context";
import { costingRows, type CostingReportRow } from "./costing-rows";
import { listReport } from "./list";

/**
 * Dish costing: expected cost, price and GP for every costed dish at each site in scope, from
 * current stock prices (not sales). Below target and incomplete costings are in red.
 */
export async function buildDishCosting(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.dish-costing");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const results = await Promise.all(
    ctx.scope.locations.map(async (l) => {
      const { data, error } = await supabase.rpc("rc_costing", {
        p_org: org,
        p_location: l.id,
      });
      if (error) throw new Error(`dish-costing: ${error.message}`);
      return (data ?? []).map((r): CostingReportRow => ({ ...r, location_id: l.id }));
    }),
  );
  const rows = costingRows(
    results.flat().sort((a, b) => a.name.localeCompare(b.name, "en-GB")),
    {
      incomplete: t("status.incomplete"),
      noPrice: t("status.noPrice"),
      below: t("status.below"),
      ok: t("status.ok"),
    },
  );
  const below = rows.filter((r) => r.bad?.includes(3)).length;
  const incomplete = rows.filter((r) => r.bad?.includes(1)).length;
  const findings: Finding[] = [{ text: t("findTotal", { count: rows.length }) }];
  if (below) findings.push({ text: t("findBelow", { count: below }), problem: true });
  if (incomplete)
    findings.push({ text: t("findIncomplete", { count: incomplete }), problem: true });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("col.gp"), t("g.gp")],
      [t("col.cost"), t("g.cost")],
      [t("status.incomplete"), t("g.incomplete")],
    ],
    findings,
    figures: [
      { label: t("fig.dishes"), value: String(rows.length) },
      { label: t("fig.below"), value: String(below), problem: below > 0 },
      { label: t("fig.incomplete"), value: String(incomplete), problem: incomplete > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.dish"), width: 2.4 },
          { label: t("col.cost") },
          { label: t("col.price") },
          { label: t("col.gp") },
          { label: t("col.target") },
          { label: t("col.status"), width: 1.6 },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: below + incomplete,
    footnote: t("footnote"),
  });
}
