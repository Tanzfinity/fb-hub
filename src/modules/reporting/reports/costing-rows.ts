import { formatPence } from "@/core/money";
import { costStatus, formatPct, type CostStatus } from "@/modules/stock/costing";
import type { ListRow } from "./list";

/** The rc_costing fields the dish costing report reads, with the site it was asked for. */
export type CostingReportRow = {
  location_id: string;
  name: string;
  is_sub_recipe: boolean;
  complete: boolean;
  cost_pence: number | null;
  price_pence: number | null;
  gp_pct: number | null;
  target_gp_pct: number;
  below_target: boolean;
};

/**
 * One row per dish (sub-recipes left out): dish, cost a portion, price incl. VAT, GP, target,
 * status. Below target is red on GP and status; an incomplete costing is red on cost and status.
 */
export function costingRows(
  rows: CostingReportRow[],
  labels: Record<CostStatus, string>,
): ListRow[] {
  return rows
    .filter((r) => !r.is_sub_recipe)
    .map((r) => {
      const status = costStatus(r);
      return {
        locationId: r.location_id,
        cells: [
          r.name,
          r.cost_pence == null ? "–" : formatPence(Math.round(r.cost_pence)),
          r.price_pence == null ? "–" : formatPence(r.price_pence),
          r.gp_pct == null ? "–" : formatPct(r.gp_pct),
          formatPct(r.target_gp_pct),
          labels[status],
        ],
        bad: status === "below" ? [3, 5] : status === "incomplete" ? [1, 5] : undefined,
      };
    });
}
