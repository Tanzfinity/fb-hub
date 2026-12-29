"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, type ActionContext } from "@/core/server-action";
import type { PostgrestError } from "@supabase/supabase-js";
import { throwCaseError } from "./errors";
import { CASE_FILES_BUCKET, CASE_KINDS, HANDLER_DOES, PERSON_ROLES } from "./shared";

/**
 * The case file. private.hr_can_open_case() decides for every function: only somebody handling this
 * case, with two-step sign-in. Whoever isn't gets "not there any more", and nothing says why.
 */
const CASES = {
  namespace: "hr.cases",
  module: "hr_pay" as const,
  permissions: ["hr.cases" as const],
};
const LINK_SECONDS = 60;
const text = (max: number) => z.string().trim().min(2).max(max);

type Answer = PromiseLike<{ data: unknown; error: PostgrestError | null }>;

/** One change to one case: checks the id, calls the database, gives its answer or one plain message. */
function onCase(
  fd: FormData,
  message: string,
  call: (caseId: string, ctx: ActionContext) => Answer | Promise<never>,
) {
  return runAction(fd, CASES, async (ctx) => {
    const id = z.uuid().safeParse(fd.get("caseId"));
    if (!id.success) return invalidInput();
    const { error } = await call(id.data, ctx);
    if (error) await throwCaseError(error, ctx.t);
    return { message: ctx.t(message) };
  });
}

function read<T>(schema: z.ZodType<T>, value: unknown): T | null {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Somebody from the list, or a name that was typed. */
function person(fd: FormData) {
  const id = read(z.uuid(), fd.get("person"));
  if (id) return { user_id: id };
  const name = read(text(120), fd.get("name"));
  return name ? { name } : null;
}

export async function openCase(_: ActionResult, fd: FormData) {
  let to = "";
  const result = await runAction(fd, CASES, async ({ ws, supabase, t, base }) => {
    const kind = read(z.enum(CASE_KINDS), fd.get("kind"));
    const place = read(z.union([z.literal(""), z.uuid()]), fd.get("locationId") ?? "");
    if (!kind || place === null) return invalidInput();
    const about = person(fd);
    const { data, error } = await supabase.rpc("hr_case_open", {
      p_org: ws.organisation.id,
      p_payload: { kind, location_id: place || null, about: about ? [about] : [] },
    });
    if (error) await throwCaseError(error, t);
    to = `${base}/staff/cases/${data}`;
  });
  if (to && result.status === "success") redirect(to);
  return result;
}

export async function addNote(_: ActionResult, fd: FormData) {
  return onCase(fd, "notes.added", async (id, { supabase, t }) => {
    const note = read(text(8000), fd.get("text"));
    if (!note) throw new ActionError(t("errors.text"));
    return supabase.rpc("hr_case_add_note", { p_case: id, p_text: note });
  });
}

const stepSchema = z.object({
  title: z.string().trim().max(120).optional(),
  on: z.union([z.literal(""), z.iso.date()]),
  by: z.union([z.literal(""), z.uuid()]),
  done: z.boolean(),
});

export async function saveStep(_: ActionResult, fd: FormData) {
  return onCase(fd, "steps.saved", async (id, { supabase }) => {
    const step = read(z.union([z.literal(""), z.uuid()]), fd.get("stepId") ?? "");
    const d = read(stepSchema, {
      title: fd.get("title") ?? undefined,
      on: fd.get("on") ?? "",
      by: fd.get("by") ?? "",
      done: fd.get("done") === "on",
    });
    if (step === null || !d) return invalidInput();
    return supabase.rpc("hr_case_save_step", { p_case: id, p_step: step || null, p_payload: d });
  });
}

export async function removeStep(_: ActionResult, fd: FormData) {
  return onCase(fd, "steps.removed", async (id, { supabase }) => {
    const step = read(z.uuid(), fd.get("stepId"));
    if (!step) return invalidInput();
    return supabase.rpc("hr_case_remove_step", { p_case: id, p_step: step });
  });
}

export async function addPerson(_: ActionResult, fd: FormData) {
  return onCase(fd, "people.added", async (id, { supabase, t }) => {
    const role = read(z.enum(PERSON_ROLES), fd.get("role"));
    const who = person(fd);
    if (!role) return invalidInput();
    if (!who) throw new ActionError(t("errors.person"));
    return supabase.rpc("hr_case_add_person", { p_case: id, p_payload: { role, ...who } });
  });
}

export async function removePerson(_: ActionResult, fd: FormData) {
  return onCase(fd, "people.removed", async (id, { supabase }) => {
    const who = read(z.uuid(), fd.get("personId"));
    if (!who) return invalidInput();
    return supabase.rpc("hr_case_remove_person", { p_case: id, p_person: who });
  });
}

export async function addHandler(_: ActionResult, fd: FormData) {
  return onCase(fd, "handlers.saved", async (id, { supabase, t }) => {
    const user = read(z.uuid(), fd.get("userId"));
    const does = read(z.enum(HANDLER_DOES), fd.get("does"));
    if (!does) return invalidInput();
    if (!user) throw new ActionError(t("errors.person"));
    return supabase.rpc("hr_case_add_handler", { p_case: id, p_user: user, p_does: does });
  });
}

export async function removeHandler(_: ActionResult, fd: FormData) {
  return onCase(fd, "handlers.removed", async (id, { supabase }) => {
    const user = read(z.uuid(), fd.get("userId"));
    if (!user) return invalidInput();
    return supabase.rpc("hr_case_remove_handler", { p_case: id, p_user: user });
  });
}

export async function sendCaseMessage(_: ActionResult, fd: FormData) {
  return onCase(fd, "messages.sent", async (id, { supabase, t }) => {
    const words = read(text(8000), fd.get("text"));
    if (!words) throw new ActionError(t("errors.text"));
    return supabase.rpc("hr_case_message", { p_case: id, p_text: words });
  });
}

export async function changeCase(_: ActionResult, fd: FormData) {
  return onCase(fd, "changed", async (id, { supabase }) => {
    const state = read(z.enum(["open", "closed"]), fd.get("state"));
    const kind = read(z.enum(CASE_KINDS), fd.get("kind"));
    if (!state && !kind) return invalidInput();
    return supabase.rpc("hr_case_update", {
      p_case: id,
      p_payload: state ? { state } : { kind: kind! },
    });
  });
}

/** Keeps the case past its keeping time while there is a claim; an empty reason ends that. */
export async function holdCase(_: ActionResult, fd: FormData) {
  return onCase(fd, "changed", async (id, { supabase }) => {
    const reason = read(z.string().trim().max(300), fd.get("reason") ?? "");
    if (reason === null) return invalidInput();
    return supabase.rpc("hr_case_hold", { p_case: id, p_reason: reason });
  });
}

/** Records a file the browser has just put in the private bucket under {org}/{case}/. */
export async function addCaseFile(_: ActionResult, fd: FormData) {
  return onCase(fd, "files.added", async (id, { ws, supabase, t }) => {
    const title = read(text(120), fd.get("title"));
    const path = read(z.string().max(300), fd.get("path"));
    if (!title) throw new ActionError(t("files.noName"));
    if (!path?.startsWith(`${ws.organisation.id}/${id}/`)) return invalidInput();
    return supabase.rpc("hr_case_add_file", { p_case: id, p_title: title, p_path: path });
  });
}

/** A one-minute link. The database writes the opening in the case's log and only then allows it. */
export async function openCaseFile(_: ActionResult, fd: FormData) {
  return runAction(fd, { ...CASES, revalidate: false }, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("fileId"));
    if (!id.success) return invalidInput();
    const { data: path, error } = await supabase.rpc("hr_case_open_file", { p_file: id.data });
    if (error) await throwCaseError(error, t);
    if (typeof path !== "string" || !path.startsWith(`${ws.organisation.id}/`))
      return invalidInput();
    const { data, error: signError } = await supabase.storage
      .from(CASE_FILES_BUCKET)
      .createSignedUrl(path, LINK_SECONDS, { download: true });
    if (signError || !data?.signedUrl) throw new ActionError(t("files.notOpened"));
    return { message: "", value: data.signedUrl };
  });
}

/** Takes the record away; the file itself is deleted by the nightly clean-up. */
export async function removeCaseFile(_: ActionResult, fd: FormData) {
  return runAction(fd, CASES, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("fileId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("hr_case_remove_file", { p_file: id.data });
    if (error) await throwCaseError(error, t);
    return { message: t("files.removed") };
  });
}
