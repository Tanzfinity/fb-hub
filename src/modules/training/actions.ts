"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { uuidSchema } from "@/core/schemas";
import { courseSchema } from "./schemas";

const NS = "training";
const MODULE = { namespace: NS, module: "training" as const };
/** Issue messages in courseSchema that have their own translation. */
const EDITOR_ERRORS = new Set([
  "title",
  "lessonTitle",
  "lessons",
  "prompt",
  "option",
  "options",
  "correct",
  "questions",
]);

export async function saveCourse(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { ...MODULE, permissions: ["training.manage"] },
    async ({ ws, supabase, t, base }) => {
      const courseId = String(fd.get("courseId") ?? "");
      if (courseId && !uuidSchema.safeParse(courseId).success) return invalidInput();
      let json: unknown;
      try {
        json = JSON.parse(String(fd.get("payload") ?? ""));
      } catch {
        return invalidInput();
      }
      const parsed = courseSchema.safeParse(json);
      if (!parsed.success) {
        const key = parsed.error.issues[0]?.message ?? "";
        throw new ActionError(t(`editor.errors.${EDITOR_ERRORS.has(key) ? key : "generic"}`));
      }
      const d = parsed.data;
      const { data, error } = await supabase.rpc("save_course_draft", {
        p_organisation_id: ws.organisation.id,
        p_course_id: courseId || null,
        p_payload: { ...d, validMonths: d.validMonths === "" ? "" : String(d.validMonths) },
      });
      if (error) await throwDbError(error);
      destination = `${base}/training/courses/${data}`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function publishCourse(_: ActionResult, fd: FormData) {
  return runAction(fd, { ...MODULE, permissions: ["training.manage"] }, async ({ supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("courseId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("publish_course", { p_course_id: id.data });
    if (error) await throwDbError(error);
    return { message: t("published") };
  });
}

export async function archiveCourse(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { ...MODULE, permissions: ["training.manage"] },
    async ({ ws, supabase, base }) => {
      const id = uuidSchema.safeParse(fd.get("courseId"));
      if (!id.success) return invalidInput();
      const { error } = await supabase
        .from("courses")
        .update({ archived_at: new Date().toISOString() })
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id);
      if (error) await throwDbError(error);
      destination = `${base}/training`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function assignTraining(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...MODULE, permissions: ["training.assign"] },
    async ({ ws, supabase, t }) => {
      const courseId = uuidSchema.safeParse(fd.get("courseId"));
      const dueOn = z.union([z.iso.date(), z.literal("")]).safeParse(fd.get("dueOn") ?? "");
      const members = fd
        .getAll("membershipIds")
        .filter((v): v is string => typeof v === "string" && uuidSchema.safeParse(v).success);
      if (!courseId.success || !dueOn.success) return invalidInput();
      if (members.length === 0) throw new ActionError(t("assign.nobody"));
      let assigned = 0;
      let already = 0;
      for (const membershipId of members.slice(0, 200)) {
        const { error } = await supabase.from("training_assignments").insert({
          organisation_id: ws.organisation.id,
          course_id: courseId.data,
          membership_id: membershipId,
          due_on: dueOn.data || null,
        });
        if (!error) assigned += 1;
        else if (error.code === "23505") already += 1;
        else await throwDbError(error);
      }
      return { message: t("assign.done", { assigned, already }) };
    },
  );
}

export async function cancelAssignment(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...MODULE, permissions: ["training.assign"] },
    async ({ ws, supabase, t }) => {
      const id = uuidSchema.safeParse(fd.get("assignmentId"));
      if (!id.success) return invalidInput();
      const { data, error } = await supabase
        .from("training_assignments")
        .update({ status: "cancelled" })
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
      return { message: t("assign.cancelled") };
    },
  );
}

export async function submitAttempt(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("assignmentId"));
    const count = z.coerce.number().int().min(0).max(50).safeParse(fd.get("questionCount"));
    if (!id.success || !count.success) return invalidInput();
    const answers: number[] = [];
    for (let i = 1; i <= count.data; i += 1) {
      const raw = fd.get(`q${i}`);
      if (raw === null) throw new ActionError(t("quiz.answerAll"));
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0 || n > 5) return invalidInput();
      answers.push(n);
    }
    const { data, error } = await supabase.rpc("submit_training_attempt", {
      p_assignment_id: id.data,
      p_answers: answers,
    });
    if (error) await throwDbError(error);
    const r = data?.[0];
    if (!r) return invalidInput();
    if (r.passed) return { message: t("quiz.passed", { score: r.score }) };
    return {
      status: "error" as const,
      message: t("quiz.failed", { score: r.score, correct: r.correct, total: r.total }),
    };
  });
}
