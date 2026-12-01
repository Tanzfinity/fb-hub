import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CheckCircle2 } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { RichText } from "@/components/ui/rich-text";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime } from "@/core/time";
import { submitAttempt } from "@/modules/training/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("training");
  return { title: t("title") };
}

export default async function AssignmentPage({
  params,
}: PageProps<"/app/[orgSlug]/training/assignments/[assignmentId]">) {
  const { orgSlug, assignmentId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "training");
  if (!uuidSchema.safeParse(assignmentId).success) notFound();
  const t = await getTranslations("training");

  const supabase = await createClient();
  const { data: a } = await supabase
    .from("training_assignments")
    .select("*")
    .eq("id", assignmentId)
    .eq("organisation_id", ws.organisation.id)
    .eq("user_id", ws.user.id)
    .maybeSingle();
  if (!a) notFound();
  const { data: course } = await supabase
    .from("courses")
    .select("*")
    .eq("id", a.course_id)
    .maybeSingle();
  if (!course?.current_version_id) notFound();
  const versionId =
    a.status === "completed" && a.completed_version_id
      ? a.completed_version_id
      : course.current_version_id;

  const [{ data: version }, { data: lessons }, { data: questions }, { data: attempts }] =
    await Promise.all([
      supabase.from("course_versions").select("pass_mark").eq("id", versionId).maybeSingle(),
      supabase
        .from("course_lessons")
        .select("id, title, body")
        .eq("version_id", versionId)
        .order("position"),
      supabase
        .from("course_questions")
        .select("id, prompt, options")
        .eq("version_id", versionId)
        .order("position"),
      supabase
        .from("training_attempts")
        .select("id, score, passed, submitted_at")
        .eq("assignment_id", assignmentId)
        .order("submitted_at", { ascending: false })
        .limit(5),
    ]);
  const open = a.status === "assigned";

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/training`, label: t("title") }}
        eyebrow={a.due_on && open ? t("dueOn", { date: formatDate(a.due_on) }) : undefined}
        title={course.title}
        description={course.description ?? undefined}
      />

      {a.status === "completed" ? (
        <Alert tone="success" title={t("learner.completedTitle")}>
          {t("learner.completedBody", {
            date: formatDateTime(a.completed_at!),
            score: a.score ?? 0,
          })}
        </Alert>
      ) : a.status === "cancelled" ? (
        <Alert tone="info">{t("learner.cancelled")}</Alert>
      ) : null}

      {(lessons ?? []).map((l, i) => (
        <Card key={l.id}>
          <CardHeader>
            <p className="eyebrow">
              {t("learner.lesson", { number: i + 1, total: lessons!.length })}
            </p>
            <CardTitle>{l.title}</CardTitle>
          </CardHeader>
          <CardContent>
            <RichText text={l.body} />
          </CardContent>
        </Card>
      ))}

      {open ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {questions?.length ? t("learner.quizTitle") : t("learner.confirmTitle")}
            </CardTitle>
            <CardDescription>
              {questions?.length
                ? t("learner.quizDescription", { passMark: version?.pass_mark ?? 80 })
                : t("learner.confirmDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={submitAttempt} className="gap-6">
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <input type="hidden" name="assignmentId" value={a.id} />
              <input type="hidden" name="questionCount" value={questions?.length ?? 0} />
              {(questions ?? []).map((q, qi) => (
                <fieldset key={q.id} className="flex flex-col gap-2">
                  <legend className="mb-2 font-semibold">
                    {qi + 1}. {q.prompt}
                  </legend>
                  {q.options.map((o, oi) => (
                    <label
                      key={oi}
                      className="border-border hover:bg-background has-[:checked]:border-primary has-[:checked]:bg-primary/5 flex min-h-12 cursor-pointer items-center gap-3 rounded-md border px-4 py-2"
                    >
                      <input
                        type="radio"
                        name={`q${qi + 1}`}
                        value={oi}
                        required
                        className="accent-primary size-5 shrink-0"
                      />
                      <span>{o}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
              <SubmitButton className="self-start">
                <CheckCircle2 aria-hidden />
                {questions?.length ? t("learner.submit") : t("learner.confirm")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {attempts?.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("learner.attempts")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-1 text-sm">
              {attempts.map((x) => (
                <li key={x.id}>
                  {formatDateTime(x.submitted_at)} — {x.score}% ·{" "}
                  {x.passed ? t("learner.passed") : t("learner.notPassed")}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
