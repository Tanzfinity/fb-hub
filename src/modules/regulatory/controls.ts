import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Workspace } from "@/core/tenancy";
import type { ControlKind } from "./schemas";

export type ControlOption = { id: string; label: string };
export type ControlLink = { obligationId: string; kind: ControlKind; refId: string };

const LIMIT = 200;

/**
 * The business's own records an obligation can point at, per kind, read through the usual RLS
 * (the person sees only what they may see). Nothing is copied; a link stores the record's id.
 */
export async function loadControlOptions(
  ws: Workspace,
): Promise<Record<ControlKind, ControlOption[]>> {
  const supabase = await createClient();
  const org = ws.organisation.id;
  const [checklists, audits, sops, plans, assets, certs, locations] = await Promise.all([
    supabase
      .from("checklist_templates")
      .select("id, name")
      .eq("organisation_id", org)
      .is("archived_at", null)
      .order("name")
      .limit(LIMIT),
    supabase
      .from("au_templates")
      .select("id, name")
      .eq("organisation_id", org)
      .is("archived_at", null)
      .order("name")
      .limit(LIMIT),
    supabase
      .from("sop_documents")
      .select("id, title")
      .eq("organisation_id", org)
      .is("archived_at", null)
      .order("title")
      .limit(LIMIT),
    supabase
      .from("fs_haccp_plans")
      .select("id, location_id")
      .eq("organisation_id", org)
      .limit(LIMIT),
    supabase
      .from("mt_assets")
      .select("id, name")
      .eq("organisation_id", org)
      .is("archived_at", null)
      .order("name")
      .limit(LIMIT),
    supabase
      .from("qualification_types")
      .select("id, name")
      .eq("organisation_id", org)
      .is("archived_at", null)
      .order("name")
      .limit(LIMIT),
    supabase.from("locations").select("id, name").eq("organisation_id", org).order("name"),
  ]);
  const rows = <T>(r: { data: T[] | null; error: unknown }) => (r.error ? [] : (r.data ?? []));
  const placeName = new Map(rows(locations).map((l) => [l.id, l.name]));
  return {
    checklist_template: rows(checklists).map((r) => ({ id: r.id, label: r.name })),
    audit_template: rows(audits).map((r) => ({ id: r.id, label: r.name })),
    sop: rows(sops).map((r) => ({ id: r.id, label: r.title })),
    haccp_plan: rows(plans).map((r) => ({ id: r.id, label: placeName.get(r.location_id) ?? "—" })),
    mt_asset: rows(assets).map((r) => ({ id: r.id, label: r.name })),
    certificate_type: rows(certs).map((r) => ({ id: r.id, label: r.name })),
    refusals_log: rows(locations).map((r) => ({ id: r.id, label: r.name })),
  };
}

/** The checks linked to these obligations. */
export async function loadControlLinks(
  ws: Workspace,
  obligationIds: string[],
): Promise<ControlLink[]> {
  if (obligationIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reg_control_links")
    .select("obligation_id, kind, ref_id")
    .eq("organisation_id", ws.organisation.id)
    .in("obligation_id", obligationIds);
  if (error) throw error;
  return (data ?? []).map((l) => ({
    obligationId: l.obligation_id!,
    kind: l.kind as ControlKind,
    refId: l.ref_id,
  }));
}
