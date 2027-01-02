"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction } from "@/core/server-action";
import { throwCaseError } from "@/modules/hr/cases/errors";
import { MOST_QUESTIONS, PARTS, helpLinesFromForm } from "./shared";

/**
 * Surveys, thank-yous, activities and questions to HR. The database decides who may do what; people
 * need no permission for their own pages. No words, answers or names are written to a log here.
 */
const ME = { namespace: "hr.listening", module: "hr_pay" as const };
const HR = { ...ME, permissions: ["hr.view" as const] };

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const id = (v: unknown) => z.uuid().safeParse(v);

/** A choice (1 to 4), words, or null where it was left empty; one for each question, in order. */
const answersSchema = z
  .array(z.union([z.number().int().min(1).max(4), z.string().max(1000), z.null()]))
  .min(1)
  .max(MOST_QUESTIONS);

/** Sends one person's answers. Nothing is refreshed on the server and nothing about it is kept there. */
export async function answerSurvey(
  orgSlug: string,
  surveyId: string,
  answers: (number | string | null)[],
): Promise<ActionResult> {
  return runAction({ orgSlug }, { ...ME, revalidate: false }, async ({ supabase, t }) => {
    const parsed = answersSchema.safeParse(answers);
    if (!id(surveyId).success || !parsed.success) return invalidInput();
    if (!parsed.data.some((a) => (typeof a === "string" ? a.trim() : a)))
      throw new ActionError(t("survey.oneAtLeast"));
    const { data, error } = await supabase.rpc("hr_survey_answer", {
      p_survey: surveyId,
      p_answers: parsed.data,
    });
    if (error) await throwCaseError(error, t);
    const sent = data as { sent: boolean; why?: string };
    if (!sent.sent) throw new ActionError(t(sent.why === "done" ? "survey.done" : "survey.ended"));
    return { message: t("survey.sent") };
  });
}

export async function sendSurvey(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ ws, supabase, t }) => {
    const place = z.array(z.uuid()).max(2).safeParse(text(fd, "place").split(":").filter(Boolean));
    const parsed = z
      .object({ clientId: z.uuid(), endsOn: z.iso.date() })
      .safeParse({ clientId: fd.get("clientId"), endsOn: fd.get("endsOn") });
    if (!place.success || !parsed.success) return invalidInput();
    const kinds = fd.getAll("kind").map(String);
    const { error } = await supabase.rpc("hr_send_survey", {
      p_org: ws.organisation.id,
      p_payload: {
        title: text(fd, "title"),
        ends_on: parsed.data.endsOn,
        location_id: place.data[0] ?? null,
        department_id: place.data[1] ?? null,
        questions: fd
          .getAll("question")
          .map((q, i) => ({ text: String(q).trim(), kind: kinds[i] ?? "choice" })),
      },
      p_client_id: parsed.data.clientId,
    });
    if (error) await throwCaseError(error, t);
    return { message: t("surveys.sent") };
  });
}

export async function endSurvey(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ supabase, t }) => {
    const survey = id(fd.get("surveyId"));
    if (!survey.success) return invalidInput();
    const { error } = await supabase.rpc("hr_end_survey", { p_survey: survey.data });
    if (error) await throwCaseError(error, t);
    return { message: t("surveys.endedToday") };
  });
}

export async function takeBackSurvey(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ supabase, t }) => {
    const survey = id(fd.get("surveyId"));
    if (!survey.success) return invalidInput();
    const { error } = await supabase.rpc("hr_take_back_survey", { p_survey: survey.data });
    if (error) await throwCaseError(error, t);
    return { message: t("surveys.takenBack") };
  });
}

export async function sendThanks(_: ActionResult, fd: FormData) {
  return runAction(fd, ME, async ({ ws, supabase, t }) => {
    const client = id(fd.get("clientId"));
    const person = id(fd.get("person"));
    if (!person.success) throw new ActionError(t("thanks.choosePerson"));
    if (!client.success) return invalidInput();
    const { error } = await supabase.rpc("hr_send_thanks", {
      p_org: ws.organisation.id,
      p_to: person.data,
      p_words: text(fd, "words"),
      p_client_id: client.data,
    });
    if (error) await throwCaseError(error, t);
    return { message: t("thanks.sent") };
  });
}

export async function changeThanks(_: ActionResult, fd: FormData) {
  return runAction(fd, ME, async ({ supabase, t }) => {
    const parsed = z
      .object({ thanksId: z.uuid(), act: z.enum(["hide", "show", "delete"]) })
      .safeParse({ thanksId: fd.get("thanksId"), act: fd.get("act") });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_change_thanks", {
      p_id: parsed.data.thanksId,
      p_do: parsed.data.act,
    });
    if (error) await throwCaseError(error, t);
    return { message: t(`thanks.did.${parsed.data.act}`) };
  });
}

export async function postActivity(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        clientId: z.uuid(),
        place: z.union([z.literal(""), z.uuid()]),
        on: z.iso.date(),
        at: z.union([z.literal(""), z.string().regex(/^\d\d:\d\d$/)]),
      })
      .safeParse({
        clientId: fd.get("clientId"),
        place: fd.get("place"),
        on: fd.get("on"),
        at: text(fd, "at"),
      });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_post_activity", {
      p_org: ws.organisation.id,
      p_payload: {
        title: text(fd, "title"),
        on: parsed.data.on,
        at: parsed.data.at,
        place: text(fd, "where"),
        details: text(fd, "details"),
        location_id: parsed.data.place || null,
      },
      p_client_id: parsed.data.clientId,
    });
    if (error) await throwCaseError(error, t);
    return { message: t("activities.posted") };
  });
}

export async function joinActivity(_: ActionResult, fd: FormData) {
  return runAction(fd, ME, async ({ supabase, t }) => {
    const activity = id(fd.get("activityId"));
    if (!activity.success) return invalidInput();
    const coming = fd.get("coming") === "yes";
    const { error } = await supabase.rpc("hr_join_activity", {
      p_id: activity.data,
      p_in: coming,
    });
    if (error) await throwCaseError(error, t);
    return { message: t(coming ? "activities.youreIn" : "activities.youreOut") };
  });
}

export async function cancelActivity(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ supabase, t }) => {
    const activity = id(fd.get("activityId"));
    if (!activity.success) return invalidInput();
    const { error } = await supabase.rpc("hr_cancel_activity", { p_id: activity.data });
    if (error) await throwCaseError(error, t);
    return { message: t("activities.cancelledNow") };
  });
}

export async function askHr(_: ActionResult, fd: FormData) {
  return runAction(fd, ME, async ({ ws, supabase, t }) => {
    const client = id(fd.get("clientId"));
    if (!client.success) return invalidInput();
    const { error } = await supabase.rpc("hr_ask", {
      p_org: ws.organisation.id,
      p_words: text(fd, "words"),
      p_client_id: client.data,
    });
    if (error) await throwCaseError(error, t);
    return { message: t("ask.sent") };
  });
}

/** The person adds something, or HR answers: the database knows which of the two it is. */
export async function sayInQuestion(_: ActionResult, fd: FormData) {
  return runAction(fd, ME, async ({ supabase, t }) => {
    const question = id(fd.get("questionId"));
    if (!question.success) return invalidInput();
    const { error } = await supabase.rpc("hr_question_say", {
      p_id: question.data,
      p_words: text(fd, "words"),
    });
    if (error) await throwCaseError(error, t);
    return { message: t("ask.added") };
  });
}

export async function deleteQuestion(_: ActionResult, fd: FormData) {
  return runAction(fd, ME, async ({ supabase, t }) => {
    const question = id(fd.get("questionId"));
    if (!question.success) return invalidInput();
    const { error } = await supabase.rpc("hr_delete_question", { p_id: question.data });
    if (error) await throwCaseError(error, t);
    return { message: t("ask.deleted") };
  });
}

/** HR settings: the four switches. */
export async function saveListening(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ ws, supabase, t }) => {
    const { error } = await supabase.rpc("hr_save_listening", {
      p_org: ws.organisation.id,
      p_parts: Object.fromEntries(PARTS.map((p) => [p, fd.get(p) === "on"])),
    });
    if (error) await throwCaseError(error, t);
  });
}

/** HR settings: surveys with their DPIA date, who sees a thank-you, and the help lines. */
export async function saveListeningChoices(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        seen: z.coerce.number().int().min(0),
        dpia: z.union([z.literal(""), z.iso.date()]),
        least: z.coerce.number().int().min(0).max(999),
        thanks: z.enum(["person", "team"]),
      })
      .safeParse({
        seen: fd.get("seen"),
        dpia: fd.get("dpia"),
        least: fd.get("least"),
        thanks: fd.get("thanksSeenBy"),
      });
    if (!parsed.success) return invalidInput();
    const all = (key: string) => fd.getAll(key).map(String);
    const { error } = await supabase.rpc("hr_save_setup", {
      p_org: ws.organisation.id,
      p_seen: parsed.data.seen,
      p_payload: {
        dpia: { surveys: parsed.data.dpia },
        parts: { surveys: fd.get("surveys") === "on" },
        survey_min_answers: parsed.data.least,
        survey_written: fd.get("written") === "on",
        thanks_seen_by: parsed.data.thanks,
        help_lines: helpLinesFromForm(all("lineName"), all("linePhone"), all("lineWeb")),
      },
    });
    if (error) await throwCaseError(error, t);
  });
}
