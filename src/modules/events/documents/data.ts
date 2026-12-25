import "server-only";
import type { Supabase } from "@/core/server-action";
import type { DocumentContent, DocumentKind, DocumentState, DraftContent } from "./types";

export type DocumentRow = {
  id: string;
  kind: DocumentKind;
  version: number;
  issued_at: string;
  issued_by: string | null;
  valid_until: string;
  accepted_name: string | null;
  accepted_on: string | null;
  accepted_how: "online" | "paper" | null;
  sheet_copied_at: string | null;
  /** Null when it could not be worked out: never guessed. */
  state: DocumentState | null;
};
const COLUMNS =
  "id, kind, version, issued_at, issued_by, valid_until, accepted_name, accepted_on, accepted_how, sheet_copied_at";

/** Every version sent for a booking, newest first, each with where it stands now. */
export async function loadDocuments(supabase: Supabase, org: string, event: string) {
  const [rows, states] = await Promise.all([
    supabase
      .from("ev_documents")
      .select(COLUMNS)
      .eq("organisation_id", org)
      .eq("event_id", event)
      .order("issued_at", { ascending: false })
      .order("id"),
    supabase.rpc("ev_document_states", { p_org: org, p_event: event }),
  ]);
  const by = new Map((states.data ?? []).map((s) => [s.document_id, s.state as DocumentState]));
  const unknown = rows.data?.some((r) => !by.has(r.id));
  return {
    documents: (rows.data ?? []).map((r) => ({ ...r, state: by.get(r.id) ?? null }) as DocumentRow),
    failed: Boolean(rows.error || states.error || unknown),
  };
}

export async function loadDocument(supabase: Supabase, org: string, event: string, id: string) {
  const { data, error } = await supabase
    .from("ev_documents")
    .select(`${COLUMNS}, content, fingerprint, accepted_at`)
    .eq("organisation_id", org)
    .eq("event_id", event)
    .eq("id", id)
    .maybeSingle();
  // A signed contract must not look as if it never existed because a read failed.
  if (error) throw new Error(`ev_documents: ${error.code}`);
  if (!data) return null;
  return data as unknown as Omit<DocumentRow, "state"> & {
    content: DocumentContent;
    fingerprint: string;
    accepted_at: string | null;
  };
}

export async function loadDrafts(supabase: Supabase, org: string, event: string) {
  const { data, error } = await supabase
    .from("ev_document_drafts")
    .select("kind, content, updated_at")
    .eq("organisation_id", org)
    .eq("event_id", event);
  const of = (kind: DocumentKind) => {
    const row = data?.find((d) => d.kind === kind);
    return row
      ? { content: row.content as unknown as DraftContent, updatedAt: row.updated_at }
      : null;
  };
  return { proposal: of("proposal"), contract: of("contract"), failed: Boolean(error) };
}

export async function loadPrices(supabase: Supabase, org: string, location: string) {
  const { data, error } = await supabase
    .from("ev_price_items")
    .select("id, name, note, section, per_person, price_pence, vat_bp, archived_at")
    .eq("organisation_id", org)
    .eq("location_id", location)
    .order("section")
    .order("name")
    .order("id");
  return { items: data ?? [], failed: Boolean(error) };
}
export type PriceItem = Awaited<ReturnType<typeof loadPrices>>["items"][number];

export async function loadSeller(supabase: Supabase, org: string, location: string) {
  const { data, error } = await supabase
    .from("ev_sales_settings")
    .select("seller_name, address, phone, email, vat_registered, show_ex_vat, privacy_url")
    .eq("organisation_id", org)
    .eq("location_id", location)
    .maybeSingle();
  return { seller: data, failed: Boolean(error) };
}

export async function loadTerms(supabase: Supabase, org: string, location: string) {
  const { data, error } = await supabase
    .from("ev_terms_versions")
    .select("version, sections, created_at")
    .eq("organisation_id", org)
    .eq("location_id", location)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  return {
    terms: data as {
      version: number;
      sections: { heading: string; text: string }[];
      created_at: string;
    } | null,
    failed: Boolean(error),
  };
}
