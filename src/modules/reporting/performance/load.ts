import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Workspace } from "@/core/tenancy";
import type { Period } from "./periods";
import { summariseBusiness, toSiteFigures, type SiteFigures } from "./figures";

export type PeriodFigures = { sites: SiteFigures[]; total: SiteFigures };

/**
 * The Performance summary figures for up to three periods, fetched in parallel (one database call
 * each). Sites come back in the caller's site order; the total adds up only the sites they can see.
 * A failed call throws, so the page shows the error page with a retry.
 */
export async function loadPerformance(
  ws: Workspace,
  sites: { id: string; name: string }[],
  periods: { current: Period; previous: Period; lastYear: Period | null },
): Promise<{ current: PeriodFigures; previous: PeriodFigures; lastYear: PeriodFigures | null }> {
  const supabase = await createClient();
  const org = ws.organisation.id;
  const names = new Map(sites.map((s) => [s.id, s.name]));
  const order = new Map(sites.map((s, i) => [s.id, i]));
  const one = async (p: Period): Promise<PeriodFigures> => {
    const { data, error } = await supabase.rpc("performance_summary", {
      p_org: org,
      p_from: p.from,
      p_to: p.to,
    });
    if (error)
      throw new Error(`Performance summary could not be loaded (${error.code ?? "unknown"})`);
    const rows = (data ?? [])
      .filter((r) => names.has(r.location_id))
      .sort((a, b) => (order.get(a.location_id) ?? 0) - (order.get(b.location_id) ?? 0))
      .map((r) => toSiteFigures(r, names.get(r.location_id) ?? ""));
    return { sites: rows, total: summariseBusiness(rows) };
  };
  const [current, previous, lastYear] = await Promise.all([
    one(periods.current),
    one(periods.previous),
    periods.lastYear ? one(periods.lastYear) : Promise.resolve(null),
  ]);
  return { current, previous, lastYear };
}
