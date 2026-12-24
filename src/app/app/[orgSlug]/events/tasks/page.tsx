import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActionRow } from "@/components/ui/open-row";
import { ListRows } from "../../_hubs/list-rows";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, EmptyState } from "@/components/ui/feedback";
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
      {error ? null : (
        <ListRows tone="peach" title={t("title")} count={tasks.length}>
          {tasks.length ? null : <EmptyState title={t("mineNoneTitle")} body={t("mineNone")} />}
          {tasks.map((task) => {
            const ev = task.ev_events as unknown as { title: string; starts_at: string };
            const late = task.due_on < today;
            return (
              <ActionRow
                key={task.id}
                title={task.title}
                meta={
                  <>
                    {t("due", { date: formatDate(task.due_on) })} ·{" "}
                    <Link
                      className="underline underline-offset-4"
                      href={`${base}/${task.event_id}`}
                    >
                      {t("forEvent", { event: ev.title, date: formatDate(ev.starts_at) })}
                    </Link>
                  </>
                }
                word={late ? t("overdue") : undefined}
                alert={late}
              >
                <ActionForm action={setTaskDone}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="taskId" value={task.id} />
                  <input type="hidden" name="done" value="1" />
                  <SubmitButton size="sm" variant="secondary" className="self-start">
                    {t("markDone")}
                  </SubmitButton>
                </ActionForm>
              </ActionRow>
            );
          })}
        </ListRows>
      )}
    </div>
  );
}
