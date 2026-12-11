import "server-only";
import { createClient } from "@/lib/supabase/server";
import { REG_CATEGORIES, type RegCategory } from "./categories";
import { toCards, toHealth, type AreaCard, type Health, type SourceState } from "./shape";

export type Dashboard = {
  cards: AreaCard[];
  health: Health;
  libraryCounts: Map<RegCategory, number>;
};

/**
 * The dashboard in three parallel reads: the newest items per area (public.reg_dashboard, at
 * most three per area in the last 90 days), the sources' health (reg_sources, no error text)
 * and the Library counts. RLS limits all three to people with regulatory.view and the module.
 * Throws on a failed read; the page shows its load error.
 */
export async function loadDashboard(): Promise<Dashboard> {
  const supabase = await createClient();
  const [rows, sources, counts] = await Promise.all([
    supabase.rpc("reg_dashboard"),
    supabase.from("reg_sources").select("status, categories, last_success_at").eq("enabled", true),
    supabase.rpc("reg_library_counts"),
  ]);
  if (rows.error) throw rows.error;
  if (sources.error) throw sources.error;
  if (counts.error) throw counts.error;
  const state = (sources.data ?? []).map((s) => ({
    status: s.status as SourceState,
    categories: s.categories,
    last_success_at: s.last_success_at,
  }));
  const libraryCounts = new Map<RegCategory, number>(REG_CATEGORIES.map((c) => [c, 0]));
  for (const c of counts.data ?? []) {
    if (libraryCounts.has(c.category as RegCategory)) {
      libraryCounts.set(c.category as RegCategory, c.documents);
    }
  }
  return { cards: toCards(rows.data ?? [], state), health: toHealth(state), libraryCounts };
}
