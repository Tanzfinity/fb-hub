import "server-only";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Workspace } from "@/core/tenancy";
import type { RegCategory } from "./categories";
import { titlePattern, type WorkspaceFilters } from "./filters";
import type { ReaderSection } from "./components/reader";
import { explanationFor, type Explanation } from "./analysis/explanation";
import { changedAnchors, removedAnchors } from "./diff";

export const LIST_PAGE_SIZE = 50;

export type ListItem = {
  id: string;
  title: string;
  authority: string | null;
  doc_type: string | null;
  status: string;
  jurisdictions: string[];
  published_at: string | null;
  effective_from: string | null;
  first_seen_at: string;
  updated_at: string;
  in_library: boolean;
};

const LIST_COLUMNS =
  "id, title, authority, doc_type, status, jurisdictions, published_at, effective_from, first_seen_at, updated_at, in_library";

/**
 * One page (50) of an area's items. Library: documents in force (in the Library, not superseded
 * or withdrawn). Updates: everything seen in the area, newest first. Filters: title search,
 * nation and document type. Reads one row more than a page to know whether a next page exists.
 */
export async function loadAreaItems(
  category: RegCategory,
  tab: "library" | "updates",
  filters: WorkspaceFilters,
  page: number,
): Promise<{ items: ListItem[]; hasMore: boolean }> {
  const supabase = await createClient();
  let query = supabase.from("reg_items").select(LIST_COLUMNS).contains("categories", [category]);
  if (tab === "library") {
    query = query.eq("in_library", true).not("status", "in", "(superseded,withdrawn)");
  } else {
    // items a platform admin found not relevant stay on record but leave the business's Updates
    query = query.neq("status", "not_relevant");
  }
  if (filters.q) query = query.ilike("title", titlePattern(filters.q));
  if (filters.nation) query = query.contains("jurisdictions", [filters.nation]);
  if (filters.type) query = query.eq("doc_type", filters.type);
  const from = (page - 1) * LIST_PAGE_SIZE;
  const { data, error } = await query
    .order(tab === "library" ? "doc_type" : "first_seen_at", {
      ascending: tab === "library",
      nullsFirst: false,
    })
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("id")
    .range(from, from + LIST_PAGE_SIZE);
  if (error) throw error;
  const rows = (data ?? []) as ListItem[];
  return { items: rows.slice(0, LIST_PAGE_SIZE), hasMore: rows.length > LIST_PAGE_SIZE };
}

export type ObligationRow = {
  id: string;
  item_id: string;
  item_title: string;
  requirement: string;
  status: string;
  review_due: string | null;
  responsible_role: string | null;
  jurisdictions: string[];
  effective_from: string | null;
  evidence_expected: string | null;
  review_frequency: string;
};

/** The business's obligations for an area's items (or one item), newest first. */
export async function loadObligations(
  ws: Workspace,
  scope: { category: RegCategory } | { itemId: string },
): Promise<ObligationRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from("reg_obligations")
    .select(
      "id, item_id, requirement, status, review_due, responsible_role, jurisdictions, effective_from, evidence_expected, review_frequency",
    )
    .eq("organisation_id", ws.organisation.id);
  if ("itemId" in scope) query = query.eq("item_id", scope.itemId);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id")
    .limit(500);
  if (error) throw error;
  const rows = data ?? [];
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.map((r) => r.item_id))];
  let items = supabase.from("reg_items").select("id, title, categories").in("id", ids);
  if ("category" in scope) items = items.contains("categories", [scope.category]);
  const { data: titles, error: e2 } = await items;
  if (e2) throw e2;
  const byId = new Map((titles ?? []).map((i) => [i.id, i.title]));
  return rows
    .filter((r) => byId.has(r.item_id))
    .map((r) => ({ ...r, item_title: byId.get(r.item_id)! }));
}

export type ItemDetail = {
  item: {
    id: string;
    title: string;
    canonical_url: string;
    authority: string | null;
    doc_type: string | null;
    status: string;
    jurisdictions: string[];
    categories: string[];
    published_at: string | null;
    effective_from: string | null;
    first_seen_at: string;
    withdrawn_at: string | null;
    changes_not_applied: boolean;
    simulated: boolean;
    current_version_id: string | null;
    /** The newer Library document that replaces this one. */
    superseded_by: string | null;
  };
  sections: ReaderSection[];
  changedAnchors: string[];
  /** Shown only once the version is verified (the database hides AI explanations until then). */
  explanation: Explanation | null;
  /** Sections the current version removed, from the previous version's text. */
  removedSections: ReaderSection[];
  versions: { id: string; version_no: number; retrieved_at: string; change_kind: string }[];
  sightings: { source: string; entry_url: string; seen_at: string }[];
  verifications: { decision: string; created_at: string; version_no: number }[];
  events: { kind: string; created_at: string }[];
  assessments: {
    id: string;
    location_id: string | null;
    status: string;
    area_keys: string[];
    department_kinds: string[];
    notes: string | null;
    decided_at: string;
  }[];
};

/** Everything the item page shows, in two rounds of parallel reads. Null: no such item (or no access). */
export async function loadItem(ws: Workspace, id: string): Promise<ItemDetail | null> {
  const supabase = await createClient();
  const { data: item, error } = await supabase
    .from("reg_items")
    .select(
      "id, title, canonical_url, authority, doc_type, status, jurisdictions, categories, published_at, effective_from, first_seen_at, withdrawn_at, changes_not_applied, simulated, current_version_id, superseded_by",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!item) return null;

  const [versions, sections, sightings, events, assessments, analyses] = await Promise.all([
    supabase
      .from("reg_item_versions")
      .select("id, version_no, retrieved_at, change_kind, changes")
      .eq("item_id", id)
      .order("version_no", { ascending: false })
      .limit(100),
    item.current_version_id
      ? fetchAll<ReaderSection>((a, b) =>
          supabase
            .from("reg_version_sections")
            .select("anchor, heading, body")
            .eq("version_id", item.current_version_id!)
            .order("ord")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [] as ReaderSection[], error: null }),
    supabase
      .from("reg_sightings")
      .select("source_id, entry_url, seen_at")
      .eq("item_id", id)
      .order("seen_at", { ascending: false })
      .limit(50),
    supabase
      .from("reg_events")
      .select("kind, created_at")
      .eq("item_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("reg_assessments")
      .select("id, location_id, status, area_keys, department_kinds, notes, decided_at")
      .eq("organisation_id", ws.organisation.id)
      .eq("item_id", id),
    item.current_version_id
      ? supabase
          .from("reg_analyses")
          .select("method, fields, created_at")
          .eq("version_id", item.current_version_id)
          .in("method", ["ai_practice", "ai_live"])
          .order("created_at", { ascending: false })
          .limit(20)
      : Promise.resolve({
          data: [] as { method: string; fields: unknown; created_at: string }[],
          error: null,
        }),
  ]);
  for (const r of [versions, sections, sightings, events, assessments, analyses])
    if (r.error) throw r.error;

  const versionRows = versions.data ?? [];
  const versionNo = new Map(versionRows.map((v) => [v.id, v.version_no]));
  const sourceIds = [...new Set((sightings.data ?? []).map((s) => s.source_id))];
  const current = versionRows.find((v) => v.id === item.current_version_id);
  const removed = removedAnchors(current?.changes);
  const previous = current ? versionRows.find((v) => v.version_no < current.version_no) : undefined;
  const [sources, verifications, removedRows] = await Promise.all([
    sourceIds.length
      ? supabase.from("reg_sources").select("id, name").in("id", sourceIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
    versionRows.length
      ? supabase
          .from("reg_verifications")
          .select("version_id, decision, created_at")
          .in("version_id", [...versionNo.keys()])
          .order("created_at", { ascending: false })
      : Promise.resolve({
          data: [] as { version_id: string; decision: string; created_at: string }[],
          error: null,
        }),
    previous && removed.length
      ? supabase
          .from("reg_version_sections")
          .select("anchor, heading, body")
          .eq("version_id", previous.id)
          .in("anchor", removed.slice(0, 200))
          .order("ord")
          .order("id")
      : Promise.resolve({ data: [] as ReaderSection[], error: null }),
  ]);
  if (sources.error) throw sources.error;
  if (verifications.error) throw verifications.error;
  if (removedRows.error) throw removedRows.error;
  const sourceName = new Map((sources.data ?? []).map((s) => [s.id, s.name]));

  return {
    item,
    sections: sections.data ?? [],
    changedAnchors: changedAnchors(current?.changes),
    explanation: explanationFor(analyses.data ?? []),
    removedSections: removedRows.data ?? [],
    versions: versionRows.map(({ id: vid, version_no, retrieved_at, change_kind }) => ({
      id: vid,
      version_no,
      retrieved_at,
      change_kind,
    })),
    sightings: (sightings.data ?? []).map((s) => ({
      source: sourceName.get(s.source_id) ?? "",
      entry_url: s.entry_url,
      seen_at: s.seen_at,
    })),
    verifications: (verifications.data ?? []).map((v) => ({
      decision: v.decision,
      created_at: v.created_at,
      version_no: versionNo.get(v.version_id) ?? 0,
    })),
    events: events.data ?? [],
    assessments: assessments.data ?? [],
  };
}
