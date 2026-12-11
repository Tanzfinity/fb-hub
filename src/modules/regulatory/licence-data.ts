import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Workspace } from "@/core/tenancy";
import type { LicenceStatus, LicenceType } from "./licences";
import type { ControlKind } from "./schemas";

export type LicenceRow = {
  id: string;
  location_id: string | null;
  type: LicenceType;
  reference: string | null;
  issuing_authority: string | null;
  holder_membership_id: string | null;
  holder_name: string | null;
  granted_on: string | null;
  expires_on: string | null;
  next_date_on: string | null;
  next_date_kind: "fee" | "renewal" | null;
  status: LicenceStatus;
  item_ids: string[];
  file_path: string | null;
  notes: string | null;
};

const COLUMNS =
  "id, location_id, type, reference, issuing_authority, holder_membership_id, holder_name, granted_on, expires_on, next_date_on, next_date_kind, status, item_ids, file_path, notes";

/** The business's licences the person can see (RLS: regulatory.view, or licences they hold). */
export async function loadLicences(ws: Workspace): Promise<LicenceRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reg_licences")
    .select(COLUMNS)
    .eq("organisation_id", ws.organisation.id)
    .order("type")
    .order("id")
    .limit(500);
  if (error) throw error;
  return (data ?? []) as LicenceRow[];
}

export type ConditionRow = {
  id: string;
  number: string | null;
  text: string;
  obligation_id: string | null;
  links: { kind: ControlKind; refId: string }[];
};

/** One licence with its conditions, their linked checks and the Library items it comes from. */
export async function loadLicence(
  ws: Workspace,
  id: string,
): Promise<{
  licence: LicenceRow;
  conditions: ConditionRow[];
  items: { id: string; title: string }[];
} | null> {
  const supabase = await createClient();
  const { data: licence, error } = await supabase
    .from("reg_licences")
    .select(COLUMNS)
    .eq("organisation_id", ws.organisation.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!licence) return null;
  const row = licence as LicenceRow;
  const [conditions, items] = await Promise.all([
    supabase
      .from("reg_licence_conditions")
      .select("id, number, text, obligation_id")
      .eq("organisation_id", ws.organisation.id)
      .eq("licence_id", id)
      .order("created_at")
      .order("id"),
    row.item_ids.length
      ? supabase.from("reg_items").select("id, title").in("id", row.item_ids)
      : Promise.resolve({ data: [] as { id: string; title: string }[], error: null }),
  ]);
  if (conditions.error) throw conditions.error;
  if (items.error) throw items.error;
  const conditionIds = (conditions.data ?? []).map((c) => c.id);
  const { data: links, error: e3 } = conditionIds.length
    ? await supabase
        .from("reg_control_links")
        .select("condition_id, kind, ref_id")
        .eq("organisation_id", ws.organisation.id)
        .in("condition_id", conditionIds)
    : { data: [] as { condition_id: string | null; kind: string; ref_id: string }[], error: null };
  if (e3) throw e3;
  return {
    licence: row,
    conditions: (conditions.data ?? []).map((c) => ({
      ...c,
      links: (links ?? [])
        .filter((l) => l.condition_id === c.id)
        .map((l) => ({ kind: l.kind as ControlKind, refId: l.ref_id })),
    })),
    items: items.data ?? [],
  };
}
