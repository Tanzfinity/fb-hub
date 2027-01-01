"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { londonLocalToIso } from "@/core/time";
import { FIGURES, GOAL_STATES, TALK_KINDS } from "./types";
import { figuresFromForm, positionFromForm } from "./words";

/**
 * Goals, one-to-ones, feedback and development. A person may act on their own without a permission,
 * so most of these ask only for the module: the database decides who is the person, who manages them
 * (staff.reviews, two-step sign-in) and refuses everybody else. No words are written to a log here.
 */
const MODULE = { namespace: "hr.growing", module: "hr_pay" as const };
const REVIEWS = { ...MODULE, permissions: ["staff.reviews" as const] };
const HR = { ...MODULE, permissions: ["hr.view" as const] };

const optionalId = z.union([z.literal(""), z.uuid()]).transform((v) => v || null);
const optionalDay = z.union([z.literal(""), z.iso.date()]).transform((v) => v || null);
const read = (fd: FormData, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, String(fd.get(k) ?? "")]));
/** The words of a text box, or the message that says how long they may be. */
const words = (fd: FormData, key: string, t: (k: string, v?: never) => string, most = 4000) => {
  const v = String(fd.get(key) ?? "").trim();
  if (v.length < 2 || v.length > most) throw new ActionError(t("errors.words"));
  return v;
};

export async function addGoal(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        level: z.enum(["person", "team", "business"]),
        person: optionalId,
        // "<property>" or "<property>:<department>"
        team: z.string().max(80),
        due: optionalDay,
        supports: optionalId,
      })
      .safeParse(read(fd, ["level", "person", "team", "due", "supports"]));
    if (!parsed.success) return invalidInput();
    const title = String(fd.get("title") ?? "").trim();
    if (title.length < 3 || title.length > 200) throw new ActionError(t("errors.goal"));
    const d = parsed.data;
    const team = z.array(z.uuid()).max(2).safeParse(d.team.split(":").filter(Boolean));
    if (!team.success || (d.level === "team" && !team.data[0])) return invalidInput();
    const { error } = await supabase.rpc("hr_add_goal", {
      p_org: ws.organisation.id,
      p_level: d.level,
      p_membership: d.person,
      p_location: team.data[0] ?? null,
      p_department: team.data[1] ?? null,
      p_title: title,
      p_due: d.due,
      p_supports: d.supports,
    });
    if (error) await throwDbError(error);
    return { message: t("goalAdded") };
  });
}

export async function updateGoal(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase }) => {
    const parsed = z
      .object({
        goalId: z.uuid(),
        state: z.enum(GOAL_STATES),
        due: optionalDay,
        words: z.string().trim().max(1000),
      })
      .safeParse(read(fd, ["goalId", "state", "due", "words"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_update_goal", {
      p_goal: parsed.data.goalId,
      p_state: parsed.data.state,
      p_due: parsed.data.due,
      p_words: parsed.data.words || null,
    });
    if (error) await throwDbError(error);
  });
}

export async function planTalk(_: ActionResult, fd: FormData) {
  return runAction(fd, REVIEWS, async ({ supabase, t }) => {
    const at = londonLocalToIso(String(fd.get("at") ?? ""));
    const parsed = z
      .object({ person: z.uuid(), kind: z.enum(TALK_KINDS) })
      .safeParse(read(fd, ["person", "kind"]));
    if (!parsed.success) return invalidInput();
    if (!at) throw new ActionError(t("errors.when"));
    const { error } = await supabase.rpc("hr_plan_meeting", {
      p_membership: parsed.data.person,
      p_kind: parsed.data.kind,
      p_at: at,
    });
    if (error) await throwDbError(error);
    return { message: t("planned") };
  });
}

/** Another time, or cancelled when the button "Cancel it" was used. */
export async function moveTalk(_: ActionResult, fd: FormData) {
  return runAction(fd, REVIEWS, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("meetingId"));
    if (!id.success) return invalidInput();
    const cancel = fd.get("cancel") === "1";
    const at = cancel ? null : londonLocalToIso(String(fd.get("at") ?? ""));
    if (!cancel && !at) throw new ActionError(t("errors.when"));
    const { error } = await supabase.rpc("hr_move_meeting", { p_meeting: id.data, p_at: at });
    if (error) await throwDbError(error);
    return { message: t(cancel ? "cancelledDone" : "moved") };
  });
}

export async function writeUpTalk(_: ActionResult, fd: FormData) {
  return runAction(fd, REVIEWS, async ({ supabase, t }) => {
    const parsed = z
      .object({
        person: z.uuid(),
        meetingId: optionalId,
        kind: z.enum(TALK_KINDS),
        on: z.iso.date(),
      })
      .safeParse(read(fd, ["person", "meetingId", "kind", "on"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_write_up", {
      p_membership: parsed.data.person,
      p_meeting: parsed.data.meetingId,
      p_kind: parsed.data.kind,
      p_held_on: parsed.data.on,
      p_words: words(fd, "words", t),
    });
    if (error) await throwDbError(error);
    return { message: t("writtenUp") };
  });
}

export async function sayInTalk(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("meetingId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("hr_meeting_say", {
      p_meeting: id.data,
      p_words: words(fd, "words", t),
    });
    if (error) await throwDbError(error);
    return { message: t("added") };
  });
}

export async function startImprovement(_: ActionResult, fd: FormData) {
  return runAction(fd, REVIEWS, async ({ supabase, t }) => {
    const parsed = z
      .object({ person: z.uuid(), ends: z.iso.date() })
      .safeParse(read(fd, ["person", "ends"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_start_improvement", {
      p_membership: parsed.data.person,
      p_words: words(fd, "words", t),
      p_goals: String(fd.get("goals") ?? "").split("\n"),
      p_help: words(fd, "help", t),
      p_ends_on: parsed.data.ends,
    });
    if (error) await throwDbError(error);
    return { message: t("planStarted") };
  });
}

export async function changeImprovement(_: ActionResult, fd: FormData) {
  return runAction(fd, REVIEWS, async ({ supabase, t }) => {
    const parsed = z
      .object({ meetingId: z.uuid(), ends: z.iso.date() })
      .safeParse(read(fd, ["meetingId", "ends"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_change_improvement", {
      p_meeting: parsed.data.meetingId,
      p_ends_on: parsed.data.ends,
      p_words: words(fd, "words", t),
    });
    if (error) await throwDbError(error);
  });
}

export async function sayFeedback(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("person"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("hr_say_feedback", {
      p_membership: id.data,
      p_words: words(fd, "words", t, 2000),
    });
    if (error) await throwDbError(error);
    return { message: t("added") };
  });
}

export async function takeBack(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase, t }) => {
    const parsed = z
      .object({ kind: z.enum(["goal", "meeting", "note", "feedback"]), id: z.string().max(40) })
      .safeParse(read(fd, ["kind", "id"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_take_back", {
      p_kind: parsed.data.kind,
      p_id: parsed.data.id,
    });
    if (error) await throwDbError(error);
    return { message: t("takenBack") };
  });
}

export async function saveWish(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase }) => {
    const parsed = z
      .object({ person: z.uuid(), position: optionalId })
      .safeParse(read(fd, ["person", "position"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_save_wish", {
      p_membership: parsed.data.person,
      p_position: parsed.data.position,
    });
    if (error) await throwDbError(error);
  });
}

export async function addStep(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase, t }) => {
    const parsed = z
      .object({ person: z.uuid(), by: optionalDay, title: z.string().trim().min(3).max(200) })
      .safeParse(read(fd, ["person", "by", "title"]));
    if (!parsed.success) throw new ActionError(t("errors.step"));
    const { error } = await supabase.rpc("hr_add_step", {
      p_membership: parsed.data.person,
      p_title: parsed.data.title,
      p_by: parsed.data.by,
      p_skill: null,
    });
    if (error) await throwDbError(error);
    return { message: t("stepAdded") };
  });
}

export async function changeStep(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase }) => {
    const parsed = z
      .object({ stepId: z.uuid(), what: z.enum(["agree", "done", "stopped", "planned"]) })
      .safeParse(read(fd, ["stepId", "what"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_change_step", {
      p_step: parsed.data.stepId,
      p_what: parsed.data.what,
    });
    if (error) await throwDbError(error);
  });
}

export async function savePosition(_: ActionResult, fd: FormData) {
  return runAction(fd, REVIEWS, async ({ ws, supabase }) => {
    const parsed = z
      .object({
        position: z.uuid(),
        skills: z.record(z.uuid(), z.enum(["learning", "competent", "trainer"])),
        next: z.array(z.uuid()).max(20),
      })
      .safeParse({ position: fd.get("position"), ...positionFromForm(fd) });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_save_position", {
      p_org: ws.organisation.id,
      p_position: parsed.data.position,
      p_skills: parsed.data.skills,
      p_next: parsed.data.next,
    });
    if (error) await throwDbError(error);
  });
}

export async function saveSuccessor(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        id: optionalId,
        position: optionalId,
        location: optionalId,
        person: optionalId,
        note: z.string().trim().max(1000),
      })
      .safeParse(read(fd, ["id", "position", "location", "person", "note"]));
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    if (!d.id && !(d.position && d.location && d.person)) throw new ActionError(t("errors.choose"));
    const { error } = await supabase.rpc("hr_save_successor", {
      p_org: ws.organisation.id,
      p_id: d.id,
      p_position: d.position,
      p_location: d.location,
      p_membership: d.person,
      p_note: d.note || null,
    });
    if (error) await throwDbError(error);
  });
}

export async function removeSuccessor(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("id"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("hr_remove_successor", { p_id: id.data });
    if (error) await throwDbError(error);
    return { message: t("successors.removed") };
  });
}

/** HR settings: how often one-to-ones happen, the six-month reminder, and the key figures of each position. */
export async function saveGrowingChoices(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        seen: z.coerce.number().int().min(0),
        weeks: z.coerce.number().int().min(0).max(52),
        days: z.coerce.number().int().min(1).max(150),
        figures: z.record(z.uuid(), z.array(z.enum(FIGURES))),
      })
      .safeParse({ ...read(fd, ["seen", "weeks", "days"]), figures: figuresFromForm(fd) });
    if (!parsed.success) throw new ActionError(t("errors.days"));
    const d = parsed.data;
    const { error } = await supabase.rpc("hr_save_setup", {
      p_org: ws.organisation.id,
      p_seen: d.seen,
      p_payload: {
        one_to_one_every_weeks: d.weeks || null,
        share_one_to_ones: fd.get("share") === "on",
        service_reminder: fd.get("reminder") === "on",
        service_reminder_days: d.days,
        key_figures: d.figures,
      },
    });
    if (error) await throwDbError(error);
  });
}
