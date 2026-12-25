"use server";

import { z } from "zod";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { uuidSchema } from "@/core/schemas";
import { londonToday } from "@/core/time";
import { supplierDatesProblem } from "./rules";
import { SUPPLIER_DOCS_BUCKET, SUPPLIER_DOC_TYPES, HYGIENE_RATINGS } from "./constants";

const NS = "foodSafety";
const MANAGE = {
  namespace: NS,
  module: "food_safety" as const,
  permissions: ["food_safety.manage" as const],
};

const get = (fd: FormData, key: string) => String(fd.get(key) ?? "");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);
const optionalDate = z.union([z.literal(""), z.iso.date()]).transform((v) => v || null);
/** yes / no / "" (not checked) → true / false / null */
const optionalYesNo = z.enum(["", "yes", "no"]).transform((v) => (v === "" ? null : v === "yes"));

/** The database's own short error codes, turned into sentences. */
const CODES: Record<string, string> = {
  condition_required: "suppliers.errors.condition",
  reason_required: "suppliers.errors.reason",
  invalid_status: "suppliers.errors.invalid",
  invalid_details: "suppliers.errors.invalid",
  invalid_doc_type: "suppliers.errors.invalid",
};
async function dbError(error: PostgrestError, t: (k: string) => string): Promise<never> {
  const key = error.code === "P0001" ? CODES[error.message] : undefined;
  if (key) throw new ActionError(t(key));
  if (error.code === "42501") throw new ActionError(t("setup.refusedSuppliers"));
  return throwDbError(error);
}

// Approval decision --------------------------------------------------------------------------

const statusSchema = z.object({
  supplierId: z.uuid(),
  status: z.enum(["not_assessed", "approved", "conditional", "suspended"]),
  conditionText: optionalText(500),
  reason: optionalText(500),
  laRegistered: optionalYesNo,
  hygieneRating: z.union([z.literal(""), z.enum(HYGIENE_RATINGS)]).transform((v) => v || null),
  ratingCheckedOn: optionalDate,
  certification: optionalText(200),
  certificationExpiresOn: optionalDate,
  hasFoodSafetySystem: optionalYesNo,
  products: optionalText(500),
  notes: optionalText(1000),
  reviewDueOn: optionalDate,
});

/** Records an approval decision with the checks behind it (a new history row each time). */
export async function setSupplierStatus(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = statusSchema.safeParse(
      Object.fromEntries(Object.keys(statusSchema.shape).map((k) => [k, get(fd, k)])),
    );
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    if (d.status === "conditional" && (d.conditionText?.length ?? 0) < 3) {
      throw new ActionError(t("suppliers.errors.condition"));
    }
    if (d.status === "suspended" && (d.reason?.length ?? 0) < 3) {
      throw new ActionError(t("suppliers.errors.reason"));
    }
    const dates = supplierDatesProblem(d, londonToday());
    if (dates) throw new ActionError(t(`suppliers.errors.${dates}`));
    const { error } = await supabase.rpc("fs_set_supplier_status", {
      p_organisation_id: ws.organisation.id,
      p_supplier_id: d.supplierId,
      p_status: d.status,
      p_details: {
        condition_text: d.conditionText,
        reason: d.reason,
        la_registered: d.laRegistered,
        hygiene_rating: d.hygieneRating,
        rating_checked_on: d.ratingCheckedOn,
        certification: d.certification,
        certification_expires_on: d.certificationExpiresOn,
        has_food_safety_system: d.hasFoodSafetySystem,
        products: d.products,
        notes: d.notes,
        review_due_on: d.reviewDueOn,
      },
    });
    if (error) await dbError(error, t);
    return { message: t("suppliers.statusSaved") };
  });
}

// Supplier details ---------------------------------------------------------------------------

const detailsSchema = z.object({
  supplierId: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
  name: z.string().trim().min(2).max(120),
  contactName: optionalText(120),
  phone: optionalText(40),
  email: optionalText(200),
  address: optionalText(300),
});

/**
 * Adds a supplier or changes its name, contact and address. The supplier list is shared with
 * Stock, so the Stock-only fields (account, order days, notes) are read back and kept as they are.
 */
export async function saveSupplier(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = detailsSchema.safeParse(
      Object.fromEntries(Object.keys(detailsSchema.shape).map((k) => [k, get(fd, k)])),
    );
    if (!parsed.success) throw new ActionError(t("suppliers.errors.name"));
    const d = parsed.data;
    let kept = { account_ref: null, order_days: null, notes: null } as {
      account_ref: string | null;
      order_days: string | null;
      notes: string | null;
    };
    if (d.supplierId) {
      const { data, error } = await supabase
        .from("suppliers")
        .select("account_ref, order_days, notes")
        .eq("id", d.supplierId)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle();
      if (error) await throwDbError(error);
      if (!data) return invalidInput();
      kept = data;
    }
    const { error } = await supabase.rpc("st_save_supplier", {
      p_organisation_id: ws.organisation.id,
      p_supplier_id: d.supplierId,
      p_name: d.name,
      p_contact_name: d.contactName,
      p_phone: d.phone,
      p_email: d.email,
      p_account_ref: kept.account_ref,
      p_order_days: kept.order_days,
      p_notes: kept.notes,
      p_address: d.address,
    });
    if (error) await dbError(error, t);
    return { message: d.supplierId ? t("suppliers.saved") : t("suppliers.added") };
  });
}

// Documents ----------------------------------------------------------------------------------

const documentSchema = z.object({
  supplierId: z.uuid(),
  docType: z.enum(SUPPLIER_DOC_TYPES),
  title: z.string().trim().min(2).max(120),
  path: z.string().max(300),
  expiresOn: optionalDate,
});

/**
 * Records a document the browser has just uploaded to the private bucket under
 * {org}/{supplier}/{uuid}.{ext} (the storage policy and the database both check the folder).
 */
export async function uploadSupplierDocument(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = documentSchema.safeParse(
      Object.fromEntries(Object.keys(documentSchema.shape).map((k) => [k, get(fd, k)])),
    );
    if (!parsed.success) throw new ActionError(t("suppliers.errors.document"));
    const d = parsed.data;
    if (!d.path.startsWith(`${ws.organisation.id}/${d.supplierId}/`)) return invalidInput();
    const { error } = await supabase.rpc("fs_add_supplier_document", {
      p_organisation_id: ws.organisation.id,
      p_supplier_id: d.supplierId,
      p_doc_type: d.docType,
      p_title: d.title,
      p_path: d.path,
      p_expires_on: d.expiresOn,
    });
    if (error) await dbError(error, t);
    return { message: t("suppliers.documents.added") };
  });
}

/** Removes a document record, then its file (the storage policy only allows unreferenced files). */
export async function removeSupplierDocument(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("documentId"));
    if (!id.success) return invalidInput();
    const { data: doc, error: readError } = await supabase
      .from("fs_supplier_documents")
      .select("path")
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle();
    if (readError) await throwDbError(readError);
    if (!doc) throw new ActionError(t("suppliers.errors.documentGone"));
    const { error } = await supabase.rpc("fs_remove_supplier_document", {
      p_organisation_id: ws.organisation.id,
      p_document_id: id.data,
    });
    if (error) await dbError(error, t);
    if (doc.path.startsWith(`${ws.organisation.id}/`)) {
      // Best effort: a file left behind is unreachable (no record refers to it).
      const { error: storageError } = await supabase.storage
        .from(SUPPLIER_DOCS_BUCKET)
        .remove([doc.path]);
      if (storageError) console.error("[food-safety] supplier document clean-up failed");
    }
    return { message: t("suppliers.documents.removed") };
  });
}
