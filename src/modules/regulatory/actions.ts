"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Translate,
} from "@/core/server-action";
import { assessSchema, controlLinkSchema, obligationSchema, prefsSchema } from "./schemas";

const NS = "regulatory";
const MODULE = "regulatory_intelligence" as const;

/** Messages the database raises as keys (P0001 'regulatory.errors.*'), shown in plain words. */
async function dbError(error: PostgrestError, t: Translate): Promise<never> {
  if (error.code === "P0001" && error.message.startsWith("regulatory.errors.")) {
    throw new ActionError(t(error.message.slice("regulatory.".length)));
  }
  return throwDbError(error);
}

const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v : undefined;
};
const list = (fd: FormData, name: string) =>
  fd.getAll(name).filter((v): v is string => typeof v === "string" && v !== "");

/** Records the business's decision about a verified item, for one property or the whole business. */
export async function assessItem(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.assess"] },
    async ({ ws, supabase, t }) => {
      const parsed = assessSchema.safeParse({
        itemId: text(fd, "itemId"),
        locationId: text(fd, "locationId"),
        status: text(fd, "status"),
        areas: list(fd, "areas"),
        departmentKinds: list(fd, "departmentKinds"),
        notes: text(fd, "notes"),
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("reg_assess", {
        p_org: ws.organisation.id,
        p_item: d.itemId,
        p_location: d.locationId,
        p_status: d.status,
        p_areas: d.areas,
        p_kinds: d.departmentKinds,
        p_notes: d.notes,
      });
      if (error) await dbError(error, t);
      return { message: t("actions.assessed") };
    },
  );
}

/** Adds or changes one of the business's obligations under a verified item. */
export async function saveObligation(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.assess"] },
    async ({ ws, supabase, t }) => {
      const parsed = obligationSchema.safeParse({
        id: text(fd, "id"),
        itemId: text(fd, "itemId"),
        requirement: text(fd, "requirement"),
        jurisdictions: list(fd, "jurisdictions"),
        responsibleRole: text(fd, "responsibleRole"),
        effectiveFrom: text(fd, "effectiveFrom"),
        evidenceExpected: text(fd, "evidenceExpected"),
        reviewFrequency: text(fd, "reviewFrequency"),
        status: text(fd, "status") || undefined,
        reviewDue: text(fd, "reviewDue"),
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("reg_obligation_save", {
        p_org: ws.organisation.id,
        p_obligation: {
          id: d.id,
          item_id: d.itemId,
          requirement: d.requirement,
          jurisdictions: d.jurisdictions,
          responsible_role: d.responsibleRole,
          effective_from: d.effectiveFrom,
          evidence_expected: d.evidenceExpected,
          review_frequency: d.reviewFrequency,
          status: d.status,
          review_due: d.reviewDue,
        },
      });
      if (error) await dbError(error, t);
      return { message: t("actions.obligationSaved") };
    },
  );
}

/** Links (or unlinks) one of the business's own checks to an obligation. References only. */
export async function toggleControlLink(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.assess"] },
    async ({ ws, supabase, t }) => {
      // The picker sends one "kind:id" choice; the unlink button sends kind and refId.
      const [choiceKind, choiceRef] = (text(fd, "choice") ?? "").split(":");
      const parsed = controlLinkSchema.safeParse({
        obligationId: text(fd, "obligationId"),
        kind: text(fd, "kind") ?? choiceKind,
        refId: text(fd, "refId") ?? choiceRef,
        on: text(fd, "on") === "1",
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("reg_control_link", {
        p_org: ws.organisation.id,
        p_obligation: d.obligationId,
        p_kind: d.kind,
        p_ref: d.refId,
        p_on: d.on,
      });
      if (error) await dbError(error, t);
      return { message: d.on ? t("actions.linked") : t("actions.unlinked") };
    },
  );
}

/** The person's own notification choices for Regulatory Intelligence. */
export async function savePrefs(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.view"] },
    async ({ ws, supabase, t }) => {
      const parsed = prefsSchema.safeParse({
        categories: list(fd, "categories"),
        digest: fd.get("digest") === "on",
        effectiveReminders: fd.get("effectiveReminders") === "on",
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("reg_prefs_save", {
        p_org: ws.organisation.id,
        p_prefs: {
          categories: d.categories,
          digest: d.digest,
          effective_reminders: d.effectiveReminders,
        },
      });
      if (error) await dbError(error, t);
      return { message: t("actions.prefsSaved") };
    },
  );
}

/** Marks the dashboard as seen now, so the header count for view-only people starts again. */
export async function markRegulatorySeen(orgSlug: string) {
  return runAction(
    { orgSlug },
    { namespace: NS, module: MODULE, permissions: ["regulatory.view"], revalidate: false },
    async ({ ws, supabase }) => {
      const { error } = await supabase.rpc("reg_prefs_save", {
        p_org: ws.organisation.id,
        p_prefs: { seen: true },
      });
      if (error) await throwDbError(error);
    },
  );
}
