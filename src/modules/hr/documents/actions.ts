"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { londonToday } from "@/core/time";
import {
  CHECK_METHODS,
  STAFF_DOCS_BUCKET,
  STAFF_DOC_KINDS,
  STAFF_DOC_LINK_SECONDS,
} from "./constants";

/**
 * Staff documents (right to work, contracts, other). The database decides and logs: HR managers
 * (hr.view with two-step sign-in) add, open and remove; the person can open their own. There is
 * deliberately no leave or sickness document here.
 */

const NS = "hr.documents";
const MODULE = { namespace: NS, module: "hr_pay" as const };
const MANAGE = { ...MODULE, permissions: ["hr.view" as const] };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const addSchema = z.object({
  membershipId: z.uuid(),
  kind: z.enum(STAFF_DOC_KINDS),
  title: z.string().trim().min(2).max(120),
  path: z.string().max(300),
  checkAgainOn: z.union([z.literal(""), z.string().regex(DATE)]),
});

/** A right-to-work document needs all three; no other document has them. */
const checkSchema = z.object({
  checkedOn: z.iso.date(),
  checkMethod: z.enum(CHECK_METHODS),
  checkedBy: z.uuid(),
});

/**
 * Records a file the browser has just uploaded to the private bucket under
 * {org}/{membership}/{uuid}.{ext} (the storage policy and the database both check the folder).
 */
export async function addStaffDocument(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = addSchema.safeParse(
      Object.fromEntries(Object.keys(addSchema.shape).map((k) => [k, fd.get(k) ?? ""])),
    );
    if (!parsed.success) throw new ActionError(t("errors.details"));
    const d = parsed.data;
    if (!d.path.startsWith(`${ws.organisation.id}/${d.membershipId}/`)) return invalidInput();
    const check =
      d.kind === "right_to_work"
        ? checkSchema.safeParse(
            Object.fromEntries(Object.keys(checkSchema.shape).map((k) => [k, fd.get(k) ?? ""])),
          )
        : null;
    if (check && !check.success) throw new ActionError(t("errors.check"));
    if (check?.data && check.data.checkedOn > londonToday())
      throw new ActionError(t("errors.checkFuture"));
    const { error } = await supabase.rpc("hr_add_document", {
      p_membership: d.membershipId,
      p_kind: d.kind,
      p_title: d.title,
      p_path: d.path,
      p_check_again_on: d.checkAgainOn || null,
      ...(check?.data
        ? {
            p_checked_on: check.data.checkedOn,
            p_check_method: check.data.checkMethod,
            p_checked_by: check.data.checkedBy,
          }
        : {}),
    });
    if (error) await throwDbError(error);
    return { message: t("added") };
  });
}

/** A one-minute download link (the database checks access and logs the opening). */
export async function openStaffDocument(_: ActionResult, fd: FormData) {
  return runAction(
    { orgSlug: String(fd.get("orgSlug") ?? "") },
    { ...MODULE, revalidate: false },
    async ({ ws, supabase, t }) => {
      const id = z.uuid().safeParse(fd.get("documentId"));
      if (!id.success) return invalidInput();
      const { data: path, error } = await supabase.rpc("hr_open_document", { p_document: id.data });
      if (error) await throwDbError(error);
      if (typeof path !== "string" || !path.startsWith(`${ws.organisation.id}/`))
        return invalidInput();
      const { data, error: signError } = await supabase.storage
        .from(STAFF_DOCS_BUCKET)
        .createSignedUrl(path, STAFF_DOC_LINK_SECONDS, { download: true });
      if (signError || !data?.signedUrl) throw new ActionError(t("errors.open"));
      return { message: "", value: data.signedUrl };
    },
  );
}

/** Removes a document record, then its file (the storage policy only allows unreferenced files). */
export async function removeStaffDocument(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("documentId"));
    if (!id.success) return invalidInput();
    const { data: path, error } = await supabase.rpc("hr_remove_document", { p_document: id.data });
    if (error) await throwDbError(error);
    if (typeof path === "string" && path.startsWith(`${ws.organisation.id}/`)) {
      // Best effort: the daily clean-up deletes anything left behind.
      const { error: storageError } = await supabase.storage.from(STAFF_DOCS_BUCKET).remove([path]);
      if (storageError) console.error("[hr] staff document clean-up failed");
    }
    return { message: t("removed") };
  });
}
