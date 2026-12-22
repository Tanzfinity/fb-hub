import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ListTodo } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { departmentCover } from "@/core/department-kind";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { eventsWorkspace } from "@/modules/events/access";
import { setTaskDone } from "@/modules/events/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.tasks");
  return { title: t("mineTitle") };
}

/** My open event tasks, soonest first, across the events I can see. */
export default async function MyEventTasksPage({
  params,
}: PageProps<"/app/[orgSlug]/events/tasks">) {
  const { orgSlug } = await params;
  const signedIn = await getWorkspace(orgSlug);
  requireModule(signedIn, "events");
  const { ws } = eventsWorkspace(signedIn, await departmentCover(signedIn), null);
  const t = await getTranslations("events.tasks");
  const te = await getTranslations("events");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/events`;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ev_tasks")
    .select("id, title, due_on, event_id, ev_events!inner(title, status, starts_at)")
    .eq("organisation_id", ws.organisation.id)
    .eq("assignee_id", ws.user.id)
    .is("done_at", null)
    .order("due_on")
    .order("id")
    .limit(200);
  const today = londonToday();
  const tasks = (data ?? []).filter((x) => {
    const ev = x.ev_events as unknown as { status: string };
    return ev.status !== "cancelled" && ev.status !== "completed";
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("mineTitle")} description={t("mineHint")} />
      <EventsTabs ws={ws} />
      {error ? <Alert tone="danger">{te("loadError")}</Alert> : null}
      {tasks.length === 0 ? (
        <EmptyState icon={ListTodo} title={t("mineNoneTitle")} body={t("mineNone")} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-border divide-y">
              {tasks.map((task) => {
                const ev = task.ev_events as unknown as { title: string; starts_at: string };
                return (
                  <li key={task.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium">{task.title}</span>
                      <span className="text-muted-foreground text-xs">
                        {t("due", { date: formatDate(task.due_on) })} ·{" "}
                        <Link className="underline" href={`${base}/${task.event_id}`}>
                          {t("forEvent", { event: ev.title, date: formatDate(ev.starts_at) })}
                        </Link>
                      </span>
                    </div>
                    {task.due_on < today ? <Badge tone="danger">{t("overdue")}</Badge> : null}
                    <ActionForm action={setTaskDone}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="taskId" value={task.id} />
                      <input type="hidden" name="done" value="1" />
                      <SubmitButton size="sm" variant="secondary">
                        {t("markDone")}
                      </SubmitButton>
                    </ActionForm>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
