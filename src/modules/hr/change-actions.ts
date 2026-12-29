"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, type ActionContext } from "@/core/server-action";
import { throwCaseError } from "./cases/errors";
import { CHANGE_KINDS } from "./changes";

/**
 * Plans for changes. private.hr_changes_can_open() decides for every function: only somebody listed
 * on the plan, with two-step sign-in, and never somebody it affects. Everybody else gets "not here
 * any more", and nothing says why.
 */
const CHANGES = {
  namespace: "hr.changes",
  module: "hr_pay" as const,
  permissions: ["hr.cases" as const],
};
type Answer = PromiseLike<{ data: unknown; error: PostgrestError | null }>;

function onPlan(
  fd: FormData,
  message: string,
  call: (changeId: string, ctx: ActionContext) => Answer | Promise<never>,
) {
  return runAction(fd, CHANGES, async (ctx) => {
    const id = z.uuid().safeParse(fd.get("changeId"));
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
const kind = z.enum(CHANGE_KINDS);
const title = z.union([z.literal(""), z.string().trim().min(2).max(120)]);
const day = z.union([z.literal(""), z.iso.date()]);
const count = z
  .string()
  .trim()
  .regex(/^\d{0,6}$/);

export async function openChange(_: ActionResult, fd: FormData) {
  let to = "";
  const result = await runAction(fd, CHANGES, async ({ ws, supabase, t, base }) => {
    const d = read(z.object({ kind, title, place: z.union([z.literal(""), z.uuid()]) }), {
      kind: fd.get("kind"),
      title: fd.get("title") ?? "",
      place: fd.get("locationId") ?? "",
    });
    if (!d) return invalidInput();
    const { data, error } = await supabase.rpc("hr_changes_open", {
      p_org: ws.organisation.id,
      p_payload: { kind: d.kind, title: d.title, location_id: d.place || null },
    });
    if (error) await throwCaseError(error, t);
    to = `${base}/staff/hr-plan/changes/${data}`;
  });
  if (to && result.status === "success") redirect(to);
  return result;
}

/** The kind, the name, how many people and the dates. An empty box clears it; a box that isn't there is left alone. */
export async function saveChange(_: ActionResult, fd: FormData) {
  return onPlan(fd, "saved", async (id, { supabase }) => {
    const seen = read(z.coerce.number().int().min(1), fd.get("seen"));
    const d = read(
      z.object({
        kind,
        title,
        people_here: count,
        people_whole: count.optional(),
        starts_on: day,
        first_on: day,
      }),
      {
        kind: fd.get("kind"),
        title: fd.get("title") ?? "",
        people_here: fd.get("peopleHere") ?? "",
        people_whole: fd.get("peopleWhole") ?? undefined,
        starts_on: fd.get("startsOn") ?? "",
        first_on: fd.get("firstOn") ?? "",
      },
    );
    if (!seen || !d) return invalidInput();
    return supabase.rpc("hr_changes_save", { p_change: id, p_seen: seen, p_payload: d });
  });
}

export async function setChangeState(_: ActionResult, fd: FormData) {
  return onPlan(fd, "saved", async (id, { supabase }) => {
    const state = read(z.enum(["open", "closed"]), fd.get("state"));
    if (!state) return invalidInput();
    return supabase.rpc("hr_changes_state", { p_change: id, p_state: state });
  });
}

export async function saveChangeStep(_: ActionResult, fd: FormData) {
  return onPlan(fd, "steps.saved", async (id, { supabase }) => {
    const step = read(z.union([z.literal(""), z.uuid()]), fd.get("stepId") ?? "");
    const d = read(
      z.object({
        title: z.string().trim().max(120).optional(),
        on: day,
        done: z.boolean(),
      }),
      {
        title: fd.get("title") ?? undefined,
        on: fd.get("on") ?? "",
        done: fd.get("done") === "on",
      },
    );
    if (step === null || !d) return invalidInput();
    return supabase.rpc("hr_changes_save_step", {
      p_change: id,
      p_step: step || null,
      p_payload: d,
    });
  });
}

export async function removeChangeStep(_: ActionResult, fd: FormData) {
  return onPlan(fd, "steps.removed", async (id, { supabase }) => {
    const step = read(z.uuid(), fd.get("stepId"));
    if (!step) return invalidInput();
    return supabase.rpc("hr_changes_remove_step", { p_change: id, p_step: step });
  });
}

/** Somebody it affects: from the list, or a name that was typed. */
export async function addAffected(_: ActionResult, fd: FormData) {
  return onPlan(fd, "people.added", async (id, { supabase, t }) => {
    const user = read(z.uuid(), fd.get("person"));
    const name = read(z.string().trim().min(2).max(120), fd.get("name"));
    if (!user && !name) throw new ActionError(t("errors.person"));
    return supabase.rpc("hr_changes_add_person", {
      p_change: id,
      p_payload: user ? { user_id: user } : { name },
    });
  });
}

export async function removeAffected(_: ActionResult, fd: FormData) {
  return onPlan(fd, "people.removed", async (id, { supabase }) => {
    const who = read(z.uuid(), fd.get("personId"));
    if (!who) return invalidInput();
    return supabase.rpc("hr_changes_remove_person", { p_change: id, p_person: who });
  });
}

export async function addPlanner(_: ActionResult, fd: FormData) {
  return onPlan(fd, "handlers.saved", async (id, { supabase, t }) => {
    const user = read(z.uuid(), fd.get("userId"));
    if (!user) throw new ActionError(t("errors.choose"));
    return supabase.rpc("hr_changes_add_handler", { p_change: id, p_user: user });
  });
}

export async function removePlanner(_: ActionResult, fd: FormData) {
  return onPlan(fd, "handlers.removed", async (id, { supabase }) => {
    const user = read(z.uuid(), fd.get("userId"));
    if (!user) return invalidInput();
    return supabase.rpc("hr_changes_remove_handler", { p_change: id, p_user: user });
  });
}

export async function addChangeNote(_: ActionResult, fd: FormData) {
  return onPlan(fd, "notes.added", async (id, { supabase, t }) => {
    const note = read(z.string().trim().min(2).max(8000), fd.get("text"));
    if (!note) throw new ActionError(t("errors.text"));
    return supabase.rpc("hr_changes_add_note", { p_change: id, p_text: note });
  });
}

/** Keeps the plan past its keeping time while there is a claim; an empty reason ends that. */
export async function holdChange(_: ActionResult, fd: FormData) {
  return onPlan(fd, "saved", async (id, { supabase }) => {
    const reason = read(z.string().trim().max(300), fd.get("reason") ?? "");
    if (reason === null) return invalidInput();
    return supabase.rpc("hr_changes_hold", { p_change: id, p_reason: reason });
  });
}
