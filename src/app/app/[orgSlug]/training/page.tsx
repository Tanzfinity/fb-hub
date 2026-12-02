import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight, GraduationCap, Plus } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("training");
  return { title: t("title") };
}

export default async function TrainingPage({ params }: PageProps<"/app/[orgSlug]/training">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "training");
  const t = await getTranslations("training");
  const base = `/app/${ws.organisation.slug}/training`;
  const manage = can(ws, "training.manage");
  const oversee = manage || can(ws, "training.assign");

  const supabase = await createClient();
  const [{ data: mine }, { data: courses }, { data: versions }, { data: open }] = await Promise.all(
    [
      supabase
        .from("training_assignments")
        .select("id, course_id, status, due_on, score, completed_at")
        .eq("organisation_id", ws.organisation.id)
        .eq("user_id", ws.user.id)
        .neq("status", "cancelled")
        .order("status")
        .order("due_on", { ascending: true, nullsFirst: false }),
      supabase
        .from("courses")
        .select("id, title, current_version_id, archived_at")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("title"),
      oversee
        ? supabase
            .from("course_versions")
            .select("course_id, status")
            .eq("organisation_id", ws.organisation.id)
            .eq("status", "draft")
        : Promise.resolve({ data: [] as { course_id: string; status: string }[] }),
      oversee
        ? supabase
            .from("training_assignments")
            .select("course_id, due_on")
            .eq("organisation_id", ws.organisation.id)
            .eq("status", "assigned")
        : Promise.resolve({ data: [] as { course_id: string; due_on: string | null }[] }),
    ],
  );
  const title = new Map((courses ?? []).map((c) => [c.id, c.title]));
  const hasDraft = new Set((versions ?? []).map((v) => v.course_id));
  const today = londonToday();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={t("description")}
        actions={
          manage ? (
            <Link href={`${base}/courses/new`} className={buttonVariants()}>
              <Plus aria-hidden />
              {t("newCourse")}
            </Link>
          ) : undefined
        }
      />
      <WorkforceTabs ws={ws} />

      <Card>
        <CardHeader>
          <CardTitle>{t("myTraining")}</CardTitle>
        </CardHeader>
        <CardContent>
          {!mine?.length ? (
            <EmptyState icon={GraduationCap} title={t("noTraining")} body={t("noTrainingHint")} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {mine.map((a) => {
                const overdue = a.status === "assigned" && a.due_on !== null && a.due_on < today;
                return (
                  <li key={a.id}>
                    <Link
                      href={`${base}/assignments/${a.id}`}
                      className="hover:bg-background -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
                    >
                      <span className="flex-1 font-semibold">{title.get(a.course_id) ?? "—"}</span>
                      {a.status === "completed" ? (
                        <Badge tone="success">
                          {t("completedOn", { date: formatDate(a.completed_at!) })}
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
                      <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {oversee ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("courses")}</CardTitle>
          </CardHeader>
          <CardContent>
            {!courses?.length ? (
              <p className="text-muted-foreground text-sm">
                {manage ? t("noCoursesManager") : t("noCourses")}
              </p>
            ) : (
              <ul className="divide-border flex flex-col divide-y">
                {courses.map((c) => {
                  const assigned = (open ?? []).filter((a) => a.course_id === c.id);
                  const late = assigned.filter((a) => a.due_on && a.due_on < today).length;
                  return (
                    <li key={c.id}>
                      <Link
                        href={`${base}/courses/${c.id}`}
                        className="hover:bg-background -mx-3 flex flex-wrap items-center gap-3 rounded-md px-3 py-3"
                      >
                        <span className="flex-1 font-semibold">{c.title}</span>
                        {!c.current_version_id ? (
                          <Badge>{t("notPublished")}</Badge>
                        ) : hasDraft.has(c.id) ? (
                          <Badge tone="warning">{t("draftChanges")}</Badge>
                        ) : null}
                        {assigned.length ? (
                          <Badge tone={late ? "danger" : "info"}>
                            {t("openCount", { count: assigned.length, late })}
                          </Badge>
                        ) : null}
                        <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
