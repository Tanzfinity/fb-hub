"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { LETTER_KINDS, contentFromForm, templateContent, type LetterContent } from "./content";

/**
 * Letters and contracts. HR side: hr.view, and the database asks for two-step sign-in and a person
 * within reach. The person's own side needs no permission: the database gives them only their own.
 * Nothing that is in a letter is written to a log here.
 */
const NS = "hr.letters";
const MODULE = { namespace: NS, module: "hr_pay" as const };
const HR = { ...MODULE, permissions: ["hr.view" as const] };

const LONGEST = { title: 120, employer: 160, address: 400, item: 2000, heading: 120, text: 6000 };
const contentSchema = z.object({
  title: z.string().max(LONGEST.title),
  employer: z.string().max(LONGEST.employer),
  employer_address: z.string().max(LONGEST.address),
  items: z.array(
    z.object({ key: z.string(), label: z.string(), value: z.string().max(LONGEST.item) }),
  ),
  sections: z
    .array(
      z.object({ heading: z.string().max(LONGEST.heading), text: z.string().max(LONGEST.text) }),
    )
    .max(40),
});
const letterId = z.object({ letterId: z.uuid() });
const seen = letterId.extend({ fingerprint: z.string().regex(/^[0-9a-f]{64}$/) });

const read = (fd: FormData, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, String(fd.get(k) ?? "")]));

/** A new draft, or a changed one. Then the letter's own page, to read it before it is sent. */
export async function saveLetter(_: ActionResult, fd: FormData) {
  let to: string | null = null;
  const result = await runAction(fd, HR, async ({ supabase, t, base }) => {
    const parsed = z
      .object({
        letterId: z.union([z.literal(""), z.uuid()]),
        membershipId: z.uuid(),
        kind: z.enum(LETTER_KINDS),
        seen: z.string().max(40),
        replaces: z.union([z.literal(""), z.uuid()]),
      })
      .safeParse(read(fd, ["letterId", "membershipId", "kind", "seen", "replaces"]));
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    const content = contentSchema.safeParse(contentFromForm(d.kind, fd));
    if (!content.success) throw new ActionError(t("errors.tooLong"));
    const { data, error } = await supabase.rpc("hr_save_letter", {
      p_id: d.letterId || null,
      p_membership: d.membershipId,
      p_kind: d.kind,
      p_content: content.data,
      p_seen: d.seen || null,
      p_replaces: d.replaces || null,
    });
    if (error) await throwDbError(error);
    to = `${base}/staff/documents/letters/${data}`;
  });
  if (to && result.status === "success") redirect(to);
  return result;
}

export async function sendLetter(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ supabase, t }) => {
    const parsed = seen.safeParse(read(fd, ["letterId", "fingerprint"]));
    if (!parsed.success) return invalidInput();
    const { data, error } = await supabase.rpc("hr_send_letter", {
      p_id: parsed.data.letterId,
      p_seen_fingerprint: parsed.data.fingerprint,
    });
    if (error) await throwDbError(error);
    const statement = (data as { statement?: string | null } | null)?.statement;
    return {
      message: statement === "given" ? t("sentWithStatement") : t("sent"),
      ...(statement === "not_ready" ? { warning: t("statementNotReady") } : {}),
    };
  });
}

export async function takeBackLetter(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ supabase, t }) => {
    const parsed = letterId.safeParse(read(fd, ["letterId"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_take_back_letter", { p_id: parsed.data.letterId });
    if (error) await throwDbError(error);
    return { message: t("takenBack") };
  });
}

export async function deleteDraft(_: ActionResult, fd: FormData) {
  let to: string | null = null;
  const result = await runAction(fd, HR, async ({ supabase, t, base }) => {
    const parsed = letterId.safeParse(read(fd, ["letterId"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_delete_draft", { p_id: parsed.data.letterId });
    if (error) await throwDbError(error);
    to = `${base}/staff/documents/letters`;
    return { message: t("draftDeleted") };
  });
  if (to && result.status === "success") redirect(to);
  return result;
}

/** The letter's words under a name, without its own first day, earlier job or pay. */
export async function saveLetterTemplate(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ ws, supabase, t }) => {
    const parsed = letterId
      .extend({ name: z.string().trim().min(2).max(80) })
      .safeParse(read(fd, ["letterId", "name"]));
    if (!parsed.success) throw new ActionError(t("errors.templateName"));
    const { data, error } = await supabase.rpc("hr_letter", { p_id: parsed.data.letterId });
    if (error) await throwDbError(error);
    const letter = data as unknown as { kind: string; content: LetterContent };
    const { error: failed } = await supabase.rpc("hr_save_letter_template", {
      p_org: ws.organisation.id,
      p_name: parsed.data.name,
      p_kind: letter.kind,
      p_content: templateContent(letter.content),
    });
    if (failed) await throwDbError(failed);
    return { message: t("templateSaved") };
  });
}

/** A question or an answer, from either side; the database works out which. */
export async function sayAboutLetter(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase, t }) => {
    const parsed = letterId
      .extend({ text: z.string().trim().min(2).max(1000) })
      .safeParse(read(fd, ["letterId", "text"]));
    if (!parsed.success) throw new ActionError(t("errors.note"));
    const { error } = await supabase.rpc("hr_letter_say", {
      p_id: parsed.data.letterId,
      p_text: parsed.data.text,
    });
    if (error) await throwDbError(error);
    return { message: t("noteSent") };
  });
}

/** Signing on a device that was signed in just now. Otherwise the browser asks for the password first (sign-form.tsx). */
export async function signLetter(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase, t }) => {
    const parsed = seen
      .extend({ name: z.string().trim().min(2).max(120), agree: z.literal("on") })
      .safeParse(read(fd, ["letterId", "fingerprint", "name", "agree"]));
    if (!parsed.success) throw new ActionError(t("errors.sign"));
    const { error } = await supabase.rpc("hr_sign_letter", {
      p_id: parsed.data.letterId,
      p_seen_fingerprint: parsed.data.fingerprint,
      p_name: parsed.data.name,
    });
    if (error) await throwDbError(error);
    return { message: t("signedThanks") };
  });
}

export async function refuseLetter(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase, t }) => {
    const parsed = letterId.safeParse(read(fd, ["letterId"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_refuse_letter", { p_id: parsed.data.letterId });
    if (error) await throwDbError(error);
    return { message: t("refusedDone") };
  });
}
