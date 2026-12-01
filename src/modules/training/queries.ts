import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { CourseInput } from "./schemas";

/**
 * Loads a course for the editor: its draft if one exists, otherwise the
 * published version (saving then creates the next draft). Needs training.manage
 * (answer keys are only readable with that permission).
 */
export async function getCourseForEditing(organisationId: string, courseId: string) {
  const supabase = await createClient();
  const { data: course } = await supabase
    .from("courses")
    .select("*")
    .eq("id", courseId)
    .eq("organisation_id", organisationId)
    .maybeSingle();
  if (!course) return null;
  const { data: versions } = await supabase
    .from("course_versions")
    .select("id, version_no, status, pass_mark")
    .eq("course_id", courseId)
    .order("version_no", { ascending: false });
  const draft = versions?.find((v) => v.status === "draft") ?? null;
  const source = draft ?? versions?.find((v) => v.id === course.current_version_id) ?? null;

  let lessons: CourseInput["lessons"] = [];
  let questions: CourseInput["questions"] = [];
  if (source) {
    const [{ data: l }, { data: q }] = await Promise.all([
      supabase
        .from("course_lessons")
        .select("title, body")
        .eq("version_id", source.id)
        .order("position"),
      supabase
        .from("course_questions")
        .select("id, prompt, options")
        .eq("version_id", source.id)
        .order("position"),
    ]);
    const ids = (q ?? []).map((x) => x.id);
    const { data: keys } = ids.length
      ? await supabase
          .from("course_answer_keys")
          .select("question_id, correct_index")
          .in("question_id", ids)
      : { data: [] as { question_id: string; correct_index: number }[] };
    const correct = new Map((keys ?? []).map((k) => [k.question_id, k.correct_index]));
    lessons = l ?? [];
    questions = (q ?? []).map((x) => ({
      prompt: x.prompt,
      options: x.options,
      correct: correct.get(x.id) ?? 0,
    }));
  }

  const initial: CourseInput = {
    title: course.title,
    description: course.description ?? "",
    validMonths: course.valid_months ?? "",
    passMark: source?.pass_mark ?? 80,
    linkedSopId: course.linked_sop_document_id ?? "",
    assignOnSopPublish: course.assign_on_sop_publish,
    lessons,
    questions,
  };
  const nextVersion = draft?.version_no ?? (versions?.[0]?.version_no ?? 0) + 1;
  return { course, initial, hasDraft: Boolean(draft), nextVersion };
}

export async function listProcedures(organisationId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("sop_documents")
    .select("id, title")
    .eq("organisation_id", organisationId)
    .is("archived_at", null)
    .order("title");
  return data ?? [];
}
