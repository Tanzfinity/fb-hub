import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { BoxBody, FACT_UNDER, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { overdueLabel } from "@/core/late-by";
import { taskRowView } from "@/modules/tasks/row-view";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeople, listPeopleEver, withCurrent } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, nowMs } from "@/core/time";
import { addTaskComment, giveTask, setTaskStatus } from "@/modules/tasks/actions";
import { AssigneeOptions } from "@/modules/tasks/components/assignee-options";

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
  const { data: task } = await loaded(
    supabase
      .from("tasks")
      .select("*")
      .eq("id", taskId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
  if (!task) notFound();

  const manager = can(ws, "tasks.manage");
  const giving = manager && task.status === "open";
  const [{ data: comments }, people, { data: role }, { data: location }, choices, { data: roles }] =
    await Promise.all([
      loaded(
        supabase
          .from("task_comments")
          .select("id, author_id, body, created_at")
          .eq("task_id", task.id)
          .order("created_at"),
      ),
      listPeopleEver(ws),
      loaded(
        task.assigned_role_id
          ? supabase.from("roles").select("name").eq("id", task.assigned_role_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ),
      loaded(
        task.location_id
          ? supabase.from("locations").select("name").eq("id", task.location_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ),
      giving ? listPeople(ws).then((active) => withCurrent(ws, active, task.assignee_id)) : [],
      loaded(
        giving
          ? supabase
              .from("roles")
              .select("id, name")
              .eq("organisation_id", ws.organisation.id)
              .is("archived_at", null)
              .order("name")
          : Promise.resolve({ data: [] }),
      ),
    ]);

  const row = taskRowView(task, nowMs());
  const isAssignee = task.assignee_id === ws.user.id || task.assigned_role_id === ws.role.id;
  const canChange = manager || isAssignee;
  const details: { label: string; value: string; alert?: boolean }[] = [
    {
      label: t("status"),
      value: [t(`statuses.${task.status}`), row.late ? overdueLabel(row.late, tc) : null]
        .filter(Boolean)
        .join(" · "),
      alert: !!row.late,
    },
    {
      label: t("fields.assignee"),
      value: task.assignee_id
        ? displayName(people, task.assignee_id)
        : role
          ? t("anyone", { role: role.name })
          : t("unassigned"),
    },
    { label: t("fields.priority"), value: t(`priorities.${task.priority}`) },
    { label: t("fields.due"), value: task.due_at ? formatDateTime(task.due_at) : "—" },
    { label: t("fields.recurrence"), value: t(`recurrences.${task.recurrence}`) },
    { label: t("fields.location"), value: location?.name ?? t("anyLocation") },
    {
      label: t("createdBy"),
      value: `${displayName(people, task.created_by)} · ${formatDateTime(task.created_at)}`,
    },
  ];
  if (task.completed_at) {
    details.push({
      label: t("completedBy"),
      value: `${displayName(people, task.completed_by)} · ${formatDateTime(task.completed_at)}`,
    });
  }

  const statusForm = (
    status: "open" | "done" | "cancelled",
    label: string,
    variant: "primary" | "secondary" | "ghost",
  ) => (
    <ActionForm action={setTaskStatus}>
      <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
      <input type="hidden" name="taskId" value={task.id} />
      <input type="hidden" name="status" value={status} />
      <SubmitButton variant={variant} size="md">
        {label}
      </SubmitButton>
    </ActionForm>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/tasks`, label: t("backToTasks") }}
        title={task.title}
        actions={
          <>
            {canChange && task.status === "open"
              ? statusForm("done", t("markDone"), "primary")
              : null}
            {manager && task.status === "open"
              ? statusForm("cancelled", t("cancel"), "ghost")
              : null}
            {manager && task.status !== "open"
              ? statusForm("open", t("reopen"), "secondary")
              : null}
          </>
        }
      />

      <TintBox heading="h2" title={t("details")} tone="peach">
        {task.description ? (
          <BoxBody>
            <p className="max-w-[70ch] text-base leading-7 break-words whitespace-pre-wrap">
              {task.description}
            </p>
          </BoxBody>
        ) : null}
        <FactRows phoneFit className={FACT_UNDER} facts={details} />
        {giving ? (
          <BoxBody>
            <ActionForm action={giveTask} className="sm:flex-row sm:items-end">
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <input type="hidden" name="taskId" value={task.id} />
              <div className="sm:w-80">
                <Field id="task-give" label={t("giveTo")}>
                  <Select
                    key={task.assignee_id ?? task.assigned_role_id ?? ""}
                    name="assignee"
                    defaultValue={
                      task.assignee_id
                        ? `user:${task.assignee_id}`
                        : task.assigned_role_id
                          ? `role:${task.assigned_role_id}`
                          : ""
                    }
                  >
                    <AssigneeOptions people={choices} roles={roles ?? []} />
                  </Select>
                </Field>
              </div>
              <SubmitButton variant="secondary" size="md" className="self-start sm:self-end">
                {t("give")}
              </SubmitButton>
            </ActionForm>
          </BoxBody>
        ) : null}
      </TintBox>

      <TintBox
        heading="h2"
        title={t("comments")}
        count={comments?.length ? comments.length : undefined}
        tone="mauve"
        description={comments?.length ? undefined : t("noComments")}
      >
        {comments?.length ? (
          <ul className="divide-border border-border divide-y border-t">
            {comments.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 px-5 py-3">
                <p className="text-muted-foreground text-sm">
                  {displayName(people, c.author_id)} · {formatDateTime(c.created_at)}
                </p>
                <p className="max-w-[70ch] break-words whitespace-pre-wrap">{c.body}</p>
              </li>
            ))}
          </ul>
        ) : null}
        <BoxBody>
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
        </BoxBody>
      </TintBox>
    </div>
  );
}
