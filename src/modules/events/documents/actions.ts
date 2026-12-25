"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { siteOrigin } from "@/lib/site-origin";
import { signedPence } from "./draft";
import { documentLink } from "./link";
import { draftContentSchema, kindSchema, priceSchema, sellerSchema, termsSchema } from "./schemas";

const manage = (namespace: string) => ({
  namespace,
  module: "events" as const,
  permissions: ["events.manage" as const],
});
const DOCS = "events.documents";
const SALES = "events.sales";

/** The database's own plain-English reason, where it gives one. */
async function check(error: PostgrestError | null): Promise<void> {
  if (!error) return;
  if (error.code === "22023" || error.code === "42501") throw new ActionError(error.message);
  return throwDbError(error);
}
async function read<T>(schema: z.ZodType<T>, value: unknown): Promise<T> {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : invalidInput();
}
function json(value: FormDataEntryValue | null): unknown {
  try {
    return JSON.parse(String(value ?? ""));
  } catch {
    return null;
  }
}

// The property's price list, business details and terms ---------------------------------
export async function saveSeller(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(SALES), async ({ ws, supabase, t }) => {
    const parsed = sellerSchema.safeParse(
      Object.fromEntries(Object.keys(sellerSchema.shape).map((k) => [k, fd.get(k) ?? undefined])),
    );
    if (!parsed.success) {
      const field = String(parsed.error.issues[0]?.path[0]);
      if (["name", "address", "phone", "email", "privacyUrl"].includes(field))
        throw new ActionError(t(`errors.${field}`));
      return invalidInput();
    }
    const d = parsed.data;
    const { error } = await supabase.rpc("ev_save_seller", {
      p_org: ws.organisation.id,
      p_location: d.locationId,
      p_payload: {
        name: d.name,
        address: d.address,
        phone: d.phone,
        email: d.email,
        privacy_url: d.privacyUrl,
        vat_registered: d.vatRegistered,
        show_ex_vat: d.vatRegistered && d.showExVat,
      },
    });
    await check(error);
    return { message: t("sellerSaved") };
  });
}

export async function savePrice(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(SALES), async ({ ws, supabase, t }) => {
    const d = await read(
      priceSchema,
      Object.fromEntries(Object.keys(priceSchema.shape).map((k) => [k, fd.get(k) ?? undefined])),
    );
    const price = signedPence(d.price);
    if (price === null || price < 0) throw new ActionError(t("errors.price"));
    const { error } = await supabase.rpc("ev_save_price", {
      p_org: ws.organisation.id,
      p_location: d.locationId,
      p_item: d.itemId,
      p_payload: {
        name: d.name,
        note: d.note,
        section: d.section,
        per_person: d.perPerson,
        price_pence: price,
        vat_bp: d.vat === "" ? null : Number(d.vat),
      },
    });
    await check(error);
    return { message: t("priceSaved", { name: d.name }) };
  });
}

export async function archivePrice(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(SALES), async ({ ws, supabase }) => {
    const { error } = await supabase.rpc("ev_archive_price", {
      p_org: ws.organisation.id,
      p_item: await read(z.uuid(), fd.get("itemId")),
      p_archived: fd.get("archived") === "1",
    });
    await check(error);
  });
}

export async function saveTerms(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(SALES), async ({ ws, supabase, t }) => {
    const { data, error } = await supabase.rpc("ev_save_terms", {
      p_org: ws.organisation.id,
      p_location: await read(z.uuid(), fd.get("locationId")),
      p_sections: await read(termsSchema, json(fd.get("sections"))),
    });
    await check(error);
    return { message: t("termsSaved", { version: data as number }) };
  });
}

// One booking's proposals and contracts -------------------------------------------------
export async function saveDraft(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(DOCS), async ({ ws, supabase, base }) => {
    const event = await read(z.uuid(), fd.get("eventId"));
    const kind = await read(kindSchema, fd.get("kind"));
    const { error } = await supabase.rpc("ev_save_draft", {
      p_org: ws.organisation.id,
      p_event: event,
      p_kind: kind,
      p_content: await read(draftContentSchema, json(fd.get("content"))),
    });
    await check(error);
    redirect(`${base}/events/${event}/documents/${kind}/check`);
  });
}

/** Freezes the draft as the next version. The link is given once: only its hash is kept. */
export async function issueDocument(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(DOCS), async ({ ws, supabase, t }) => {
    const event = await read(z.uuid(), fd.get("eventId"));
    const kind = await read(kindSchema, fd.get("kind"));
    // What is sent is what this person has just read, not what a colleague saved meanwhile.
    const { data: draft } = await supabase
      .from("ev_document_drafts")
      .select("updated_at")
      .eq("organisation_id", ws.organisation.id)
      .eq("event_id", event)
      .eq("kind", kind)
      .maybeSingle();
    if (!draft || draft.updated_at !== fd.get("read")) throw new ActionError(t("errors.changed"));
    const { data, error } = await supabase.rpc("ev_issue_document", {
      p_org: ws.organisation.id,
      p_event: event,
      p_kind: kind,
    });
    await check(error);
    const made = data as { id: string; version: number; token: string };
    return {
      message: t("made", { kind: t(`kinds.${kind}`), version: made.version }),
      link: documentLink(await siteOrigin(), made.token),
      data: { id: made.id },
    };
  });
}

const forDocument = (fd: FormData) => read(z.uuid(), fd.get("documentId"));

export async function newDocumentLink(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(DOCS), async ({ ws, supabase, t }) => {
    const { data, error } = await supabase.rpc("ev_new_document_link", {
      p_org: ws.organisation.id,
      p_document: await forDocument(fd),
    });
    await check(error);
    return { message: t("linkMade"), link: documentLink(await siteOrigin(), data as string) };
  });
}

export async function withdrawDocument(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(DOCS), async ({ ws, supabase, t }) => {
    const { error } = await supabase.rpc("ev_withdraw_document", {
      p_org: ws.organisation.id,
      p_document: await forDocument(fd),
    });
    await check(error);
    return { message: t("withdrawn") };
  });
}

export async function recordSignature(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(DOCS), async ({ ws, supabase, t }) => {
    const { error } = await supabase.rpc("ev_record_signature", {
      p_org: ws.organisation.id,
      p_document: await forDocument(fd),
      p_name: String(fd.get("name") ?? ""),
      p_on: await read(z.iso.date(), fd.get("signedOn")),
    });
    await check(error);
    return { message: t("signatureSaved") };
  });
}

export async function copyToSheet(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(DOCS), async ({ ws, supabase, t }) => {
    const { data, error } = await supabase.rpc("ev_document_to_sheet", {
      p_org: ws.organisation.id,
      p_document: await forDocument(fd),
    });
    await check(error);
    return { message: t("copied", { count: data as number }) };
  });
}
