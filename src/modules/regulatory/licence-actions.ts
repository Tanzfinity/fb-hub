"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import {
  LICENCE_BUCKET,
  conditionLinkSchema,
  conditionSchema,
  licenceCopyPath,
  licenceSchema,
} from "./licence-schemas";

const NS = "regulatory";
const MODULE = "regulatory_intelligence" as const;
const COPY_LINK_SECONDS = 60;

const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v : undefined;
};

/** Adds or changes a licence in the business's register. */
export async function saveLicence(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.licences"] },
    async ({ ws, supabase, t }) => {
      const parsed = licenceSchema.safeParse({
        id: text(fd, "id"),
        locationId: text(fd, "locationId"),
        type: text(fd, "type"),
        reference: text(fd, "reference"),
        issuingAuthority: text(fd, "issuingAuthority"),
        holderMembershipId: text(fd, "holderMembershipId"),
        holderName: text(fd, "holderName"),
        grantedOn: text(fd, "grantedOn"),
        expiresOn: text(fd, "expiresOn"),
        nextDateOn: text(fd, "nextDateOn"),
        nextDateKind: text(fd, "nextDateKind"),
        status: text(fd, "status") || undefined,
        itemIds: fd.getAll("itemIds").filter((v) => typeof v === "string" && v),
        notes: text(fd, "notes"),
      });
      if (!parsed.success) {
        if (parsed.error.issues.some((i) => i.path[0] === "nextDateKind")) {
          throw new ActionError(t("licences.errors.nextDateKind"));
        }
        return invalidInput();
      }
      const d = parsed.data;
      const { data: id, error } = await supabase.rpc("reg_licence_save", {
        p_org: ws.organisation.id,
        p_licence: {
          id: d.id,
          location_id: d.locationId,
          type: d.type,
          reference: d.reference,
          issuing_authority: d.issuingAuthority,
          holder_membership_id: d.holderMembershipId,
          holder_name: d.holderName,
          granted_on: d.grantedOn,
          expires_on: d.expiresOn,
          next_date_on: d.nextDateOn,
          next_date_kind: d.nextDateKind,
          status: d.status,
          item_ids: d.itemIds,
          notes: d.notes,
        },
      });
      if (error) await throwDbError(error);
      return { message: t("licences.saved"), data: { id } };
    },
  );
}

/** Adds or changes one condition written on the licence. */
export async function saveCondition(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.licences"] },
    async ({ ws, supabase, t }) => {
      const parsed = conditionSchema.safeParse({
        id: text(fd, "id"),
        licenceId: text(fd, "licenceId"),
        number: text(fd, "number"),
        text: text(fd, "text"),
        obligationId: text(fd, "obligationId"),
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("reg_licence_condition_save", {
        p_org: ws.organisation.id,
        p_condition: {
          id: d.id,
          licence_id: d.licenceId,
          number: d.number,
          text: d.text,
          obligation_id: d.obligationId,
        },
      });
      if (error) await throwDbError(error);
      return { message: t("licences.conditionSaved") };
    },
  );
}

/** Removes a condition (for one entered by mistake). */
export async function deleteCondition(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.licences"] },
    async ({ ws, supabase, t }) => {
      const id = z.string().uuid().safeParse(text(fd, "id"));
      if (!id.success) return invalidInput();
      const { error } = await supabase.rpc("reg_licence_condition_delete", {
        p_org: ws.organisation.id,
        p_condition: id.data,
      });
      if (error) await throwDbError(error);
      return { message: t("licences.conditionDeleted") };
    },
  );
}

/**
 * Records the scanned copy the browser has just uploaded under <org>/<licence>/<name>. The
 * bucket only takes PDF, JPEG and PNG up to 10 MB; the database checks the path and that the
 * file exists.
 */
export async function setLicenceCopy(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.licences"] },
    async ({ ws, supabase, t }) => {
      const licenceId = z.string().uuid().safeParse(text(fd, "licenceId"));
      const path = text(fd, "path") ?? "";
      if (!licenceId.success || !licenceCopyPath(path, ws.organisation.id, licenceId.data)) {
        return invalidInput();
      }
      const { error } = await supabase.rpc("reg_licence_file_set", {
        p_org: ws.organisation.id,
        p_licence: licenceId.data,
        p_path: path,
      });
      if (error) await throwDbError(error);
      return { message: t("licences.copySaved") };
    },
  );
}

/** A one-minute link to the scanned copy, for anyone who can see the licence (RLS decides). */
export async function openLicenceCopy(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, revalidate: false },
    async ({ ws, supabase, t }) => {
      const licenceId = z.string().uuid().safeParse(text(fd, "licenceId"));
      if (!licenceId.success) return invalidInput();
      const { data, error } = await supabase
        .from("reg_licences")
        .select("file_path")
        .eq("organisation_id", ws.organisation.id)
        .eq("id", licenceId.data)
        .maybeSingle();
      if (error) await throwDbError(error);
      if (!data?.file_path) throw new ActionError(t("licences.noCopy"));
      const { data: signed, error: e2 } = await supabase.storage
        .from(LICENCE_BUCKET)
        .createSignedUrl(data.file_path, COPY_LINK_SECONDS);
      if (e2 || !signed) throw new ActionError(t("licences.copyError"));
      return { link: signed.signedUrl };
    },
  );
}

/** Links (or unlinks) one of the business's own checks to a licence condition. References only. */
export async function toggleConditionLink(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.licences"] },
    async ({ ws, supabase, t }) => {
      const [choiceKind, choiceRef] = (text(fd, "choice") ?? "").split(":");
      const parsed = conditionLinkSchema.safeParse({
        conditionId: text(fd, "conditionId"),
        kind: text(fd, "kind") ?? choiceKind,
        refId: text(fd, "refId") ?? choiceRef,
        on: text(fd, "on") === "1",
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("reg_condition_link", {
        p_org: ws.organisation.id,
        p_condition: d.conditionId,
        p_kind: d.kind,
        p_ref: d.refId,
        p_on: d.on,
      });
      if (error) await throwDbError(error);
      return { message: d.on ? t("actions.linked") : t("actions.unlinked") };
    },
  );
}
