import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, MessageSquare, RotateCcw, XCircle } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { ListRows } from "@/components/ui/list-row";
import { formatLate } from "@/core/late-by";
import { taskRowView } from "@/modules/tasks/row-view";
import { Badge } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, nowMs } from "@/core/time";
import { addTaskComment, setTaskStatus } from "@/modules/tasks/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("tasks");
  return { title: t("title") };
}

export default async function TaskPage({ params }: PageProps<"/app/[orgSlug]/tasks/[taskId]">) {
  const { orgSlug, taskId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "tasks");
  if (!uuidSchema.safeParse(taskId).success) notFound();
  const [t, tc] = await Promise.all([getTranslations("tasks"), getTranslations("common")]);

  const supabase = await createClient();
  const { data: task } = await supabase
    .from("tasks")
    .select("*")
    .eq("id", taskId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!task) notFound();

  const [{ data: comments }, people, { data: role }, { data: location }] = await Promise.all([
    supabase
      .from("task_comments")
      .select("id, author_id, body, created_at")
      .eq("task_id", task.id)
      .order("created_at"),
    listPeople(ws),
    task.assigned_role_id
      ? supabase.from("roles").select("name").eq("id", task.assigned_role_id).maybeSingle()
      : Promise.resolve({ data: null }),
    task.location_id
      ? supabase.from("locations").select("name").eq("id", task.location_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const row = taskRowView(task, nowMs());
  const isAssignee = task.assignee_id === ws.user.id || task.assigned_role_id === ws.role.id;
  const canChange = can(ws, "tasks.manage") || isAssignee;
  const details: [string, string][] = [
    [
      t("fields.assignee"),
      task.assignee_id
        ? displayName(people, task.assignee_id)
        : role
          ? t("anyone", { role: role.name })
          : t("unassigned"),
    ],
    [t("fields.priority"), t(`priorities.${task.priority}`)],
    [t("fields.due"), task.due_at ? formatDateTime(task.due_at) : "—"],
    [t("fields.recurrence"), t(`recurrences.${task.recurrence}`)],
    [t("fields.location"), location?.name ?? t("anyLocation")],
    [
      t("createdBy"),
      `${displayName(people, task.created_by)} · ${formatDateTime(task.created_at)}`,
    ],
  ];
  if (task.completed_at) {
    details.push([
      t("completedBy"),
      `${displayName(people, task.completed_by)} · ${formatDateTime(task.completed_at)}`,
    ]);
  }

  const statusForm = (
    status: "open" | "done" | "cancelled",
    label: string,
    variant: "primary" | "secondary" | "ghost",
    Icon: typeof CheckCircle2,
  ) => (
    <ActionForm action={setTaskStatus}>
      <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
      <input type="hidden" name="taskId" value={task.id} />
      <input type="hidden" name="status" value={status} />
      <SubmitButton variant={variant} size="md">
        <Icon aria-hidden />
        {label}
      </SubmitButton>
    </ActionForm>
  );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/tasks`, label: t("backToTasks") }}
        title={task.title}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Badge
          tone={
            task.status === "done" ? "success" : task.status === "cancelled" ? "neutral" : "info"
          }
        >
          {t(`statuses.${task.status}`)}
        </Badge>
        {row.done ? null : <Badge tone={row.pill}>{t(`priorities.${task.priority}`)}</Badge>}
        {row.late ? (
          <Badge tone="danger">{`${t("overdue")} · ${formatLate(row.late, tc)}`}</Badge>
        ) : null}
        {canChange && task.status === "open"
          ? statusForm("done", t("markDone"), "primary", CheckCircle2)
          : null}
        {can(ws, "tasks.manage") && task.status === "open"
          ? statusForm("cancelled", t("cancel"), "ghost", XCircle)
          : null}
        {can(ws, "tasks.manage") && task.status !== "open"
          ? statusForm("open", t("reopen"), "secondary", RotateCcw)
          : null}
      </div>

      {task.description ? (
        <p className="max-w-[70ch] text-base leading-7 break-words whitespace-pre-wrap">
          {task.description}
        </p>
      ) : null}
      <dl className="bg-surface-muted grid gap-x-6 gap-y-3 rounded-2xl p-5 text-sm sm:grid-cols-[auto_1fr]">
        {details.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="font-semibold break-words">{v}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="comments-title" className="flex flex-col gap-3">
        <h2
          id="comments-title"
          className="flex items-center gap-2 text-lg font-extrabold tracking-tight"
        >
          <MessageSquare className="text-accent-text size-5" aria-hidden />
          {t("comments")}
        </h2>
        {comments?.length ? (
          <ListRows>
            {comments.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 px-4 py-3">
                <p className="text-muted-foreground text-[13px]">
                  {displayName(people, c.author_id)} · {formatDateTime(c.created_at)}
                </p>
                <p className="max-w-[70ch] text-sm break-words whitespace-pre-wrap">{c.body}</p>
              </li>
            ))}
          </ListRows>
        ) : (
          <p className="text-muted-foreground text-sm">{t("noComments")}</p>
        )}
        <ActionForm action={addTaskComment}>
          <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
          <input type="hidden" name="taskId" value={task.id} />
          <Field id="comment" label={t("addComment")}>
            <Textarea name="body" required maxLength={2000} className="min-h-20" />
          </Field>
          <SubmitButton variant="secondary" size="md" className="self-start">
            {t("postComment")}
          </SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}
