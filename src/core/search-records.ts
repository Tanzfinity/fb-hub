import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isSearchKind, SEARCH_KINDS, type SearchKind } from "./search";
import { searchesKind } from "./department-menu";
import { loadMenuScope } from "./home";
import { menuModules } from "./spa-access";
import type { Workspace } from "./tenancy";

export type SearchRecord = { id: string; title: string; detail: string | null };

/**
 * One search (Phase A2): a single call to `public.search_workspace`, which runs as the signed-in
 * user, so RLS and the module checks limit results to what they can already open. Returns the
 * kinds in menu order, each with at most six records. Unknown kinds are dropped, and someone
 * limited to their departments gets only the kinds their menu has.
 */
export async function searchRecords(
  ws: Workspace,
  q: string,
): Promise<{ kind: SearchKind; records: SearchRecord[] }[]> {
  const term = q.trim().slice(0, 80);
  if (term.length < 2) return [];
  const supabase = await createClient();
  const [{ data, error }, scope, modules] = await Promise.all([
    supabase.rpc("search_workspace", { p_org: ws.organisation.id, p_q: term }),
    loadMenuScope(ws),
    menuModules(ws),
  ]);
  if (error) {
    // Until the migration is on a database (PostgREST: function not found), search finds no
    // records rather than failing the page; people are still found from the team list.
    if (error.code === "PGRST202") return [];
    throw new Error(`search_workspace failed: ${error.message}`);
  }
  const byKind = new Map<SearchKind, SearchRecord[]>();
  for (const row of data ?? []) {
    if (!isSearchKind(row.kind) || !searchesKind(scope, row.kind)) continue;
    // Treatments open on a spa page: left out when every spa page is closed to the person.
    if (row.kind === "treatments" && !modules.has("spa")) continue;
    const list = byKind.get(row.kind) ?? [];
    list.push({ id: row.id, title: row.title, detail: row.detail });
    byKind.set(row.kind, list);
  }
  return SEARCH_KINDS.filter((k) => byKind.has(k)).map((kind) => ({
    kind,
    records: byKind.get(kind)!,
  }));
}
