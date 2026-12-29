import "server-only";
import type { Supabase } from "@/core/server-action";
import { addDays } from "@/core/time";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { SUPPLIER_DOCS_BUCKET, SUPPLIER_DOC_LINK_SECONDS } from "./constants";
import { rejectionRate, supplierAttention, type SupplierStatus } from "./rules";
import { loaded } from "@/lib/supabase/loaded";

export type SupplierListRow = {
  id: string;
  name: string;
  status: SupplierStatus;
  reviewDueOn: string | null;
  documents: number;
  attention: ReturnType<typeof supplierAttention>;
  deliveries: number;
  rejected: number;
  rejection: ReturnType<typeof rejectionRate>;
  /** Suspended, review overdue, an expired document or rejection rate at or over the limit. */
  red: boolean;
};

/** Days of delivery history behind the list's rejection rate. */
export const DELIVERY_WINDOW_DAYS = 90;

/**
 * The supplier list for Food safety: current status, review date, documents and the last
 * 90 days of delivery checks (RLS: the caller's organisation and the properties they can see).
 */
export async function loadSupplierList(supabase: Supabase, orgId: string, today: string) {
  const since = addDays(today, -(DELIVERY_WINDOW_DAYS - 1));
  const [suppliers, docs, deliveries] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from("fs_supplier_current")
        .select("supplier_id, name, status, review_due_on")
        .eq("organisation_id", orgId)
        .is("archived_at", null)
        .order("name")
        .order("supplier_id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from("fs_supplier_documents")
        .select("id, supplier_id, expires_on")
        .eq("organisation_id", orgId)
        .order("id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from("fs_deliveries")
        .select("id, supplier_id, outcome")
        .eq("organisation_id", orgId)
        .not("supplier_id", "is", null)
        .gte("recorded_at", `${since}T00:00:00Z`)
        .order("recorded_at")
        .order("id")
        .range(from, to),
    ),
  ]);
  const error = suppliers.error ?? docs.error ?? deliveries.error;

  const docsBy = new Map<string, { expires_on: string | null }[]>();
  for (const d of docs.data ?? []) {
    docsBy.set(d.supplier_id, [...(docsBy.get(d.supplier_id) ?? []), d]);
  }
  const countsBy = new Map<string, { total: number; rejected: number }>();
  for (const d of deliveries.data ?? []) {
    const c = countsBy.get(d.supplier_id as string) ?? { total: 0, rejected: 0 };
    c.total += 1;
    if (d.outcome === "rejected") c.rejected += 1;
    countsBy.set(d.supplier_id as string, c);
  }

  const rows: SupplierListRow[] = (suppliers.data ?? []).map((s) => {
    const supplierDocs = docsBy.get(s.supplier_id) ?? [];
    const attention = supplierAttention(
      { status: s.status, review_due_on: s.review_due_on, docs: supplierDocs },
      today,
    );
    const c = countsBy.get(s.supplier_id) ?? { total: 0, rejected: 0 };
    const rejection = rejectionRate(c.total, c.rejected);
    return {
      id: s.supplier_id,
      name: s.name,
      status: s.status,
      reviewDueOn: s.review_due_on,
      documents: supplierDocs.length,
      attention,
      deliveries: c.total,
      rejected: c.rejected,
      rejection,
      red:
        s.status === "suspended" ||
        attention.reviewOverdue ||
        attention.expired > 0 ||
        rejection.red,
    };
  });
  return { rows, error };
}

/** One supplier with its approval history, documents and delivery checks. */
export async function loadSupplier(supabase: Supabase, orgId: string, supplierId: string) {
  const [supplier, history, documents, deliveries, locations] = await Promise.all([
    supabase
      .from("suppliers")
      .select("id, name, contact_name, phone, email, address, archived_at")
      .eq("organisation_id", orgId)
      .eq("id", supplierId)
      .maybeSingle(),
    supabase
      .from("fs_supplier_statuses")
      .select(
        "id, status, condition_text, reason, la_registered, hygiene_rating, rating_checked_on, certification, certification_expires_on, has_food_safety_system, products, notes, review_due_on, set_by, set_at",
      )
      .eq("organisation_id", orgId)
      .eq("supplier_id", supplierId)
      .order("set_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(200),
    supabase
      .from("fs_supplier_documents")
      .select("id, doc_type, title, path, expires_on, uploaded_by, uploaded_at")
      .eq("organisation_id", orgId)
      .eq("supplier_id", supplierId)
      .order("uploaded_at", { ascending: false })
      .order("id"),
    fetchAll((from, to) =>
      supabase
        .from("fs_deliveries")
        .select(
          "id, location_id, items, outcome, issue, recorded_at, supplier_status_at_delivery, unapproved_reason",
        )
        .eq("organisation_id", orgId)
        .eq("supplier_id", supplierId)
        .order("recorded_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    supabase.from("locations").select("id, name").eq("organisation_id", orgId),
  ]);
  return {
    supplier: supplier.data,
    history: history.data ?? [],
    documents: documents.data ?? [],
    deliveries: deliveries.data ?? [],
    locationNames: new Map((locations.data ?? []).map((l) => [l.id, l.name])),
    error:
      supplier.error ?? history.error ?? documents.error ?? deliveries.error ?? locations.error,
  };
}

/** One-minute links to supplier files (storage policy: food_safety.manage only). */
export async function signSupplierDocuments(supabase: Supabase, paths: string[]) {
  if (!paths.length) return new Map<string, string>();
  const { data } = await loaded(
    supabase.storage.from(SUPPLIER_DOCS_BUCKET).createSignedUrls(paths, SUPPLIER_DOC_LINK_SECONDS),
  );
  return new Map(
    (data ?? [])
      .filter((d) => d.path && d.signedUrl && !d.error)
      .map((d) => [d.path as string, d.signedUrl]),
  );
}

/**
 * Suppliers to pick from on a delivery check, with what the warning needs (status and
 * document expiry dates). Archived suppliers are left out. `failed` when the list or the
 * expiry dates could not be read, so a warning may be missing.
 */
export async function loadDeliverySuppliers(supabase: Supabase, orgId: string) {
  const [suppliers, docs] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from("fs_supplier_current")
        .select("supplier_id, name, status")
        .eq("organisation_id", orgId)
        .is("archived_at", null)
        .order("name")
        .order("supplier_id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from("fs_supplier_documents")
        .select("id, supplier_id, expires_on")
        .eq("organisation_id", orgId)
        .not("expires_on", "is", null)
        .order("id")
        .range(from, to),
    ),
  ]);
  const docsBy = new Map<string, { expires_on: string | null }[]>();
  for (const d of docs.data ?? []) {
    docsBy.set(d.supplier_id, [...(docsBy.get(d.supplier_id) ?? []), { expires_on: d.expires_on }]);
  }
  return {
    failed: Boolean(suppliers.error || docs.error),
    suppliers: (suppliers.data ?? []).map((s) => ({
      id: s.supplier_id,
      name: s.name,
      status: s.status,
      docs: docsBy.get(s.supplier_id) ?? [],
    })),
  };
}
