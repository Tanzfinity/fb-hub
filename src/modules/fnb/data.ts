import "server-only";
import type { Supabase } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAll, fetchInChunks } from "@/lib/supabase/fetch-all";
import { loaded } from "@/lib/supabase/loaded";

type T = Database["public"]["Tables"];
export type PrepItem = T["fnb_prep_items"]["Row"];
export type PrepList = T["fnb_prep_lists"]["Row"];
export type PrepTask = T["fnb_prep_tasks"]["Row"];
export type EightySix = T["fnb_eighty_six"]["Row"];
export type Refusal = T["fnb_refusals"]["Row"];
export type RefusalNote = T["fnb_refusal_notes"]["Row"];
export type Department = { id: string; name: string };

/** Lists stay small (one property, one day): one list's tasks never approach 1,000 rows. */
export async function loadPrepDay(
  ws: Workspace,
  supabase: Supabase,
  locationId: string,
  date: string,
) {
  const org = ws.organisation.id;
  const { data: lists, error } = await supabase
    .from("fnb_prep_lists")
    .select("*")
    .eq("organisation_id", org)
    .eq("location_id", locationId)
    .eq("service_date", date)
    .order("period")
    .limit(10);
  const ids = (lists ?? []).map((l) => l.id);
  const { data: tasks, error: taskError } = ids.length
    ? await supabase
        .from("fnb_prep_tasks")
        .select("*")
        .eq("organisation_id", org)
        .in("list_id", ids)
        .order("sort")
        .order("id")
        .limit(1000)
    : { data: [] as PrepTask[], error: null };
  return {
    lists: (lists ?? []) as PrepList[],
    tasks: (tasks ?? []) as PrepTask[],
    failed: Boolean(error || taskError),
  };
}

export async function loadPrepLibrary(ws: Workspace, supabase: Supabase, locationId: string) {
  const { data, error } = await supabase
    .from("fnb_prep_items")
    .select("*")
    .eq("organisation_id", ws.organisation.id)
    .eq("location_id", locationId)
    .order("sort")
    .order("name")
    .order("id")
    .limit(1000);
  return { items: (data ?? []) as PrepItem[], failed: Boolean(error) };
}

/** Kitchen departments at a property (or business-wide) the caller can see. */
export async function loadDepartments(ws: Workspace, supabase: Supabase, locationId: string) {
  const { data } = await loaded(
    supabase
      .from("departments")
      .select("id, name, location_id")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .or(`location_id.is.null,location_id.eq.${locationId}`)
      .order("name")
      .limit(200),
  );
  return (data ?? []).map((d) => ({ id: d.id, name: d.name })) as Department[];
}

/** The board's entries from the last 24 hours (active ones and those brought back or expired). */
export async function loadEightySix(ws: Workspace, supabase: Supabase, locationId: string) {
  const since = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  const { data, error } = await supabase
    .from("fnb_eighty_six")
    .select("*")
    .eq("organisation_id", ws.organisation.id)
    .eq("location_id", locationId)
    .gte("marked_at", since)
    .order("marked_at", { ascending: false })
    .order("id")
    .limit(500);
  return { rows: (data ?? []) as EightySix[], failed: Boolean(error) };
}

/** Refusals RLS lets the caller see (their own, or all for managers) since a date, with notes. */
export async function loadRefusals(
  ws: Workspace,
  supabase: Supabase,
  locationId: string,
  sinceIso: string,
  untilIso?: string,
) {
  const { data, error } = await fetchAll<Refusal>((from, to) => {
    const q = supabase
      .from("fnb_refusals")
      .select("*")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", locationId)
      .gte("occurred_at", sinceIso);
    return (untilIso ? q.lt("occurred_at", untilIso) : q)
      .order("occurred_at", { ascending: false })
      .order("id")
      .range(from, to);
  });
  const rows = data ?? [];
  const { data: notes } = await loaded(
    fetchInChunks<RefusalNote>(
      rows.map((r) => r.id),
      100,
      (chunk) =>
        supabase
          .from("fnb_refusal_notes")
          .select("*")
          .eq("organisation_id", ws.organisation.id)
          .in("refusal_id", chunk)
          .order("created_at")
          .order("id"),
    ),
  );
  return { rows, notes: notes ?? [], failed: Boolean(error) };
}
