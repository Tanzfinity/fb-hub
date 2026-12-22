"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Supabase,
} from "@/core/server-action";
import { uuidSchema } from "@/core/schemas";

const NS = "sops";

const ids = (fd: FormData, key: string) =>
  fd
    .getAll(key)
    .filter((v): v is string => typeof v === "string" && uuidSchema.safeParse(v).success);

const contentSchema = z.object({
  title: z.string().trim().min(2, "title").max(160, "title"),
  categoryId: z.union([z.uuid(), z.literal("")]).default(""),
  newCategory: z.string().trim().max(80).default(""),
  body: z.string().max(50000).default(""),
  changeSummary: z.string().trim().max(500).default(""),
});

function readContent(fd: FormData) {
  return contentSchema.safeParse({
    title: fd.get("title") ?? "",
    categoryId: fd.get("categoryId") ?? "",
    newCategory: fd.get("newCategory") ?? "",
    body: fd.get("body") ?? "",
    changeSummary: fd.get("changeSummary") ?? "",
  });
}

async function resolveCategory(
  supabase: Supabase,
  orgId: string,
  categoryId: string,
  newCategory: string,
) {
  if (newCategory) {
    const { data: existing } = await supabase
      .from("sop_categories")
      .select("id")
      .eq("organisation_id", orgId)
      .eq("name", newCategory)
      .maybeSingle();
    if (existing) return existing.id;
    const { data, error } = await supabase
      .from("sop_categories")
      .insert({ organisation_id: orgId, name: newCategory })
      .select("id")
      .single();
    if (error) await throwDbError(error);
    return data!.id;
  }
  return categoryId || null;
}

export async function createSop(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "sop_library", permissions: ["sops.edit"] },
    async ({ ws, supabase, t, base }) => {
      const parsed = readContent(fd);
      if (!parsed.success) throw new ActionError(t("errors.title"));
      const d = parsed.data;
      const categoryId = await resolveCategory(
        supabase,
        ws.organisation.id,
        d.categoryId,
        d.newCategory,
      );

      const { data: doc, error } = await supabase
        .from("sop_documents")
        .insert({ organisation_id: ws.organisation.id, title: d.title, category_id: categoryId })
        .select("id")
        .single();
      if (error) await throwDbError(error);
      const { error: vError } = await supabase.from("sop_versions").insert({
        organisation_id: ws.organisation.id,
        document_id: doc!.id,
        version_no: 1,
        body: d.body,
        change_summary: d.changeSummary || null,
        requires_acknowledgement: fd.get("requiresAcknowledgement") === "on",
        target_role_ids: ids(fd, "targetRoleIds"),
        target_location_ids: ids(fd, "targetLocationIds"),
      });
      if (vError) await throwDbError(vError);
      destination = `${base}/sops/${doc!.id}`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function saveSopDraft(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "sop_library", permissions: ["sops.edit"] },
    async ({ ws, supabase, t, base }) => {
      const versionId = uuidSchema.safeParse(fd.get("versionId"));
      const parsed = readContent(fd);
      if (!versionId.success) return invalidInput();
      if (!parsed.success) throw new ActionError(t("errors.title"));
      const d = parsed.data;

      const { data: version } = await supabase
        .from("sop_versions")
        .select("id, document_id, status")
        .eq("id", versionId.data)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle();
      if (!version) return invalidInput();
      // Submitted in another tab: nothing may be written (no half-saved title).
      if (version.status !== "draft" && version.status !== "rejected") {
        throw new ActionError(t("errors.notDraft"));
      }

      const { data: doc } = await supabase
        .from("sop_documents")
        .select("current_version_id")
        .eq("id", version.document_id)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle();
      if (!doc) return invalidInput();
      const categoryId = await resolveCategory(
        supabase,
        ws.organisation.id,
        d.categoryId,
        d.newCategory,
      );
      // Never published yet: the document itself carries the title. Once a version
      // is live, a new title waits on the draft and is applied when it's approved.
      const live = doc.current_version_id !== null;
      if (!live) {
        const { error: docError } = await supabase
          .from("sop_documents")
          .update({ title: d.title, category_id: categoryId })
          .eq("id", version.document_id)
          .eq("organisation_id", ws.organisation.id);
        if (docError) await throwDbError(docError);
      }

      const { error } = await supabase
        .from("sop_versions")
        .update({
          ...(live ? { draft_title: d.title, draft_category_id: categoryId } : {}),
          body: d.body,
          change_summary: d.changeSummary || null,
          requires_acknowledgement: fd.get("requiresAcknowledgement") === "on",
          target_role_ids: ids(fd, "targetRoleIds"),
          target_location_ids: ids(fd, "targetLocationIds"),
        })
        .eq("id", version.id)
        .eq("organisation_id", ws.organisation.id);
      if (error) await throwDbError(error);

      if (fd.get("then") === "submit") {
        const { error: tError } = await supabase.rpc("sop_transition", {
          p_version_id: version.id,
          p_action: "submit",
        });
        if (tError) await throwDbError(tError);
      }
      destination = `${base}/sops/${version.document_id}`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function startNewSopVersion(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "sop_library", permissions: ["sops.edit"] },
    async ({ ws, supabase, base }) => {
      const docId = uuidSchema.safeParse(fd.get("documentId"));
      if (!docId.success) return invalidInput();
      const { data: versions } = await supabase
        .from("sop_versions")
        .select(
          "id, version_no, status, body, change_summary, requires_acknowledgement, target_role_ids, target_location_ids",
        )
        .eq("document_id", docId.data)
        .eq("organisation_id", ws.organisation.id)
        .order("version_no", { ascending: false });
      if (!versions?.length) return invalidInput();
      const working = versions.find((v) => ["draft", "in_review", "rejected"].includes(v.status));
      if (!working) {
        const source = versions.find((v) => v.status === "published") ?? versions[0];
        const { error } = await supabase.from("sop_versions").insert({
          organisation_id: ws.organisation.id,
          document_id: docId.data,
          version_no: versions[0].version_no + 1,
          body: source.body,
          change_summary: null,
          requires_acknowledgement: source.requires_acknowledgement,
          target_role_ids: source.target_role_ids,
          target_location_ids: source.target_location_ids,
        });
        if (error) await throwDbError(error);
      }
      destination = `${base}/sops/${docId.data}/edit`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function transitionSop(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "sop_library" }, async ({ supabase, t }) => {
    const versionId = uuidSchema.safeParse(fd.get("versionId"));
    const action = z.enum(["submit", "approve", "reject"]).safeParse(fd.get("action"));
    if (!versionId.success || !action.success) return invalidInput();
    const comment = String(fd.get("comment") ?? "").trim();
    const { data, error } = await supabase.rpc("sop_transition", {
      p_version_id: versionId.data,
      p_action: action.data,
      p_comment: comment || null,
    });
    if (error) await throwDbError(error);
    return { message: t(`transitions.${data}`) };
  });
}

export async function acknowledgeSop(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "sop_library" }, async ({ ws, supabase, t }) => {
    const versionId = uuidSchema.safeParse(fd.get("versionId"));
    if (!versionId.success) return invalidInput();
    const { error } = await supabase
      .from("sop_acknowledgements")
      .insert({ organisation_id: ws.organisation.id, version_id: versionId.data });
    if (error && error.code !== "23505") await throwDbError(error);
    return { message: t("acknowledged") };
  });
}

export async function archiveSop(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "sop_library", permissions: ["sops.edit"] },
    async ({ ws, supabase, base }) => {
      const docId = uuidSchema.safeParse(fd.get("documentId"));
      if (!docId.success) return invalidInput();
      const { error } = await supabase
        .from("sop_documents")
        .update({ archived_at: new Date().toISOString() })
        .eq("id", docId.data)
        .eq("organisation_id", ws.organisation.id);
      if (error) await throwDbError(error);
      destination = `${base}/sops`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}
