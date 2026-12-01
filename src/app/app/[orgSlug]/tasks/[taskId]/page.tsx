import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, MessageSquare, RotateCcw, XCircle } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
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
  const t = await getTranslations("tasks");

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

      <Card>
        <CardContent className="pt-5 sm:pt-6">
          {task.description ? <p className="mb-4 whitespace-pre-wrap">{task.description}</p> : null}
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
            {details.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquare className="size-5" aria-hidden />
            {t("comments")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {comments?.length ? (
            <ul className="flex flex-col gap-3">
              {comments.map((c) => (
                <li key={c.id} className="bg-background rounded-md p-3">
                  <p className="text-muted-foreground text-xs">
                    {displayName(people, c.author_id)} · {formatDateTime(c.created_at)}
                  </p>
                  <p className="mt-1 text-sm whitespace-pre-wrap">{c.body}</p>
                </li>
              ))}
            </ul>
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
        </CardContent>
      </Card>
    </div>
  );
}
