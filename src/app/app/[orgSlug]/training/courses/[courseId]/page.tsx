import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Pencil, X } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { buttonVariants } from "@/components/ui/button";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { listTeam } from "@/core/people";
import {
  archiveCourse,
  assignTraining,
  cancelAssignment,
  publishCourse,
} from "@/modules/training/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("training");
  return { title: t("course") };
}

export default async function CoursePage({
  params,
}: PageProps<"/app/[orgSlug]/training/courses/[courseId]">) {
  const { orgSlug, courseId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "training");
  const manage = can(ws, "training.manage");
  const assign = can(ws, "training.assign");
  if ((!manage && !assign) || !uuidSchema.safeParse(courseId).success) notFound();
  const t = await getTranslations("training");
  const slug = ws.organisation.slug;

  const supabase = await createClient();
  const [{ data: course }, { data: versions }, { data: assignments }, team] = await Promise.all([
    supabase
      .from("courses")
      .select("*")
      .eq("id", courseId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
    supabase
      .from("course_versions")
      .select("id, version_no, status, pass_mark, published_at")
      .eq("course_id", courseId)
      .order("version_no", { ascending: false }),
    supabase
      .from("training_assignments")
      .select("id, membership_id, status, due_on, score, completed_at, source")
      .eq("course_id", courseId)
      .neq("status", "cancelled")
      .order("assigned_at", { ascending: false }),
    listTeam(ws),
  ]);
  if (!course || course.archived_at) notFound();
  const [{ count: lessonCount }, { count: questionCount }, { data: sop }] = await Promise.all([
    course.current_version_id
      ? supabase
          .from("course_lessons")
          .select("id", { count: "exact", head: true })
          .eq("version_id", course.current_version_id)
      : Promise.resolve({ count: 0 }),
    course.current_version_id
      ? supabase
          .from("course_questions")
          .select("id", { count: "exact", head: true })
          .eq("version_id", course.current_version_id)
      : Promise.resolve({ count: 0 }),
    course.linked_sop_document_id
      ? supabase
          .from("sop_documents")
          .select("id, title")
          .eq("id", course.linked_sop_document_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const published = versions?.find((v) => v.id === course.current_version_id) ?? null;
  const draft = versions?.find((v) => v.status === "draft") ?? null;
  const person = new Map(team.map((m) => [m.membershipId, m.name]));
  const openFor = new Set(
    (assignments ?? []).filter((a) => a.status === "assigned").map((a) => a.membership_id),
  );
  const today = londonToday();
  const completed = (assignments ?? []).filter((a) => a.status === "completed").length;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/training`, label: t("title") }}
        eyebrow={
          published ? t("versionNumber", { number: published.version_no }) : t("notPublished")
        }
        title={course.title}
        description={course.description ?? undefined}
        actions={
          manage ? (
            <Link
              href={`/app/${slug}/training/courses/${courseId}/edit`}
              className={buttonVariants({ variant: "secondary" })}
            >
              <Pencil aria-hidden />
              {t("editCourse")}
            </Link>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="grid gap-x-6 gap-y-3 pt-6 text-sm sm:grid-cols-2">
          {[
            [
              t("summary.content"),
              t("summary.contentValue", {
                lessons: lessonCount ?? 0,
                questions: questionCount ?? 0,
              }),
            ],
            [t("summary.passMark"), published ? `${published.pass_mark}%` : "—"],
            [
              t("summary.validity"),
              course.valid_months
                ? t("summary.months", { count: course.valid_months })
                : t("summary.noExpiry"),
            ],
            [
              t("summary.linkedSop"),
              sop
                ? `${sop.title}${course.assign_on_sop_publish ? ` · ${t("summary.autoAssign")}` : ""}`
                : "—",
            ],
            [t("summary.completed"), String(completed)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </CardContent>
      </Card>

      {manage && draft ? (
        <Alert
          tone={published ? "warning" : "info"}
          title={t("draft.title", { number: draft.version_no })}
        >
          <p>{published ? t("draft.bodyUpdate") : t("draft.bodyFirst")}</p>
          <ActionForm action={publishCourse} className="mt-3">
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="courseId" value={courseId} />
            <SubmitButton size="md" className="self-start">
              {t("draft.publish")}
            </SubmitButton>
          </ActionForm>
        </Alert>
      ) : null}

      {assign && published ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("assign.title")}</CardTitle>
            <CardDescription>{t("assign.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={assignTraining}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="courseId" value={courseId} />
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium">{t("assign.people")}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {team.map((m) => (
                    <CheckboxTile
                      key={m.membershipId}
                      name="membershipIds"
                      value={m.membershipId}
                      label={m.name}
                      hint={openFor.has(m.membershipId) ? t("assign.alreadyOpen") : m.roleName}
                      disabled={openFor.has(m.membershipId)}
                    />
                  ))}
                </div>
              </fieldset>
              <Field id="dueOn" label={t("assign.dueOn")} optionalLabel={t("optional")}>
                <Input type="date" name="dueOn" min={today} className="sm:w-56" />
              </Field>
              <SubmitButton className="self-start">{t("assign.submit")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("progress.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          {!assignments?.length ? (
            <p className="text-muted-foreground text-sm">{t("progress.none")}</p>
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {assignments.map((a) => {
                const overdue = a.status === "assigned" && a.due_on !== null && a.due_on < today;
                return (
                  <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-semibold">{person.get(a.membership_id) ?? "—"}</span>
                      <span className="text-muted-foreground text-xs">
                        {a.source === "sop" ? t("progress.fromSop") : t("progress.manual")}
                      </span>
                    </span>
                    {a.status === "completed" ? (
                      <Badge tone="success">
                        {t("progress.completed", {
                          date: formatDateTime(a.completed_at!),
                          score: a.score ?? 0,
                        })}
                      </Badge>
                    ) : (
                      <Badge tone={overdue ? "danger" : "info"}>
                        {overdue
                          ? t("overdue")
                          : a.due_on
                            ? t("dueOn", { date: formatDate(a.due_on) })
                            : t("toDo")}
                      </Badge>
                    )}
                    {assign && a.status === "assigned" ? (
                      <ActionForm action={cancelAssignment}>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="assignmentId" value={a.id} />
                        <SubmitButton
                          size="icon"
                          variant="ghost"
                          aria-label={t("progress.cancel", {
                            name: person.get(a.membership_id) ?? "",
                          })}
                        >
                          <X aria-hidden />
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {manage ? (
        <ActionForm action={archiveCourse}>
          <input type="hidden" name="orgSlug" value={slug} />
          <input type="hidden" name="courseId" value={courseId} />
          <SubmitButton variant="ghost" className="self-start">
            {t("archive")}
          </SubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}
