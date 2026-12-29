import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { TintBox } from "@/components/ui/tint-box";
import { PageHeader } from "@/components/app-shell/page-header";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { LinkTabs } from "@/components/ui/link-tabs";
import { overdueLabel } from "@/core/late-by";
import { taskRowView } from "@/modules/tasks/row-view";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeople } from "@/core/people";
import { canOpenDepartment } from "@/core/department-access";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, nowMs } from "@/core/time";
import { createTask } from "@/modules/tasks/actions";
import { getCurrentProperty } from "@/core/properties";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("tasks");
  return { title: t("title") };
}

export default async function TasksPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/tasks">) {
  const { orgSlug } = await params;
  const { view: viewParam, new: newParam } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "tasks");
  const [t, tc] = await Promise.all([getTranslations("tasks"), getTranslations("common")]);
  const manager = can(ws, "tasks.manage");
  const view = viewParam === "done" ? "done" : viewParam === "team" && manager ? "team" : "mine";
  const base = `/app/${ws.organisation.slug}/tasks`;
  const adding = newParam === "task";

  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  let query = supabase
    .from("tasks")
    .select(
      "id, title, priority, due_at, status, assignee_id, assigned_role_id, recurrence, location_id",
    )
    .eq("organisation_id", ws.organisation.id);
  // Tasks at the selected property, plus tasks not tied to any property.
  if (current) query = query.or(`location_id.is.null,location_id.eq.${current.id}`);
  // Filter "Mine" in the database, so a busy business's other tasks never push
  // the person's own past the row limit.
  if (view === "mine")
    query = query.or(`assignee_id.eq.${ws.user.id},assigned_role_id.eq.${ws.role.id}`);
  if (view === "done")
    query = query
      .in("status", ["done", "cancelled"])
      .order("completed_at", { ascending: false })
      .limit(50);
  else query = query.eq("status", "open").order("due_at", { ascending: true, nullsFirst: false });
  const [
    { data: tasks, error: tasksError },
    people,
    { data: roles },
    { data: locations },
    { data: departments },
  ] = await Promise.all([
    query,
    listPeople(ws),
    loaded(
      supabase
        .from("roles")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .from("locations")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .from("departments")
        .select("id, name, location_id")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
  ]);
  const myRole = ws.role.id;
  const visible = (tasks ?? []).filter((task) =>
    view === "mine" ? task.assignee_id === ws.user.id || task.assigned_role_id === myRole : true,
  );
  const roleName = new Map((roles ?? []).map((r) => [r.id, r.name]));
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const now = nowMs();

  const tabs = [
    { href: `${base}?view=mine`, label: t("views.mine"), active: view === "mine" },
    ...(manager
      ? [{ href: `${base}?view=team`, label: t("views.team"), active: view === "team" }]
      : []),
    { href: `${base}?view=done`, label: t("views.done"), active: view === "done" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          adding ? undefined : (
            <Button asChild>
              <Link href={`${base}?view=${view}&new=task#new-task`}>{t("newTask")}</Link>
            </Button>
          )
        }
      />
      {tasksError ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}

      {/* Opened by "New task" here and by "New › Task" in the header (Phase A3). */}
      {adding ? (
        <TintBox
          heading="h2"
          id="new-task"
          title={t("newTask")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <div className="border-border border-t px-5 pt-4 pb-5">
            <ActionForm action={createTask} className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <div className="sm:col-span-2">
                <Field id="task-title" label={t("fields.title")}>
                  <Input
                    name="title"
                    required
                    minLength={2}
                    maxLength={200}
                    placeholder={t("titlePlaceholder")}
                  />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field
                  id="task-description"
                  label={t("fields.description")}
                  optionalLabel={t("optional")}
                >
                  <Textarea name="description" maxLength={2000} className="min-h-20" />
                </Field>
              </div>
              {manager ? (
                <Field id="task-assignee" label={t("fields.assignee")}>
                  <Select name="assignee" defaultValue={`user:${ws.user.id}`}>
                    <option value="">{t("unassigned")}</option>
                    <optgroup label={t("people")}>
                      {people.map((p) => (
                        <option key={p.userId} value={`user:${p.userId}`}>
                          {p.name}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label={t("roles")}>
                      {(roles ?? []).map((r) => (
                        <option key={r.id} value={`role:${r.id}`}>
                          {t("anyone", { role: r.name })}
                        </option>
                      ))}
                    </optgroup>
                  </Select>
                </Field>
              ) : null}
              <Field id="task-priority" label={t("fields.priority")}>
                <Select name="priority" defaultValue="normal">
                  {(["low", "normal", "high", "urgent"] as const).map((p) => (
                    <option key={p} value={p}>
                      {t(`priorities.${p}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="task-due" label={t("fields.due")} optionalLabel={t("optional")}>
                <Input name="dueAt" type="datetime-local" />
              </Field>
              <Field id="task-recurrence" label={t("fields.recurrence")}>
                <Select name="recurrence" defaultValue="none">
                  {(["none", "daily", "weekly"] as const).map((r) => (
                    <option key={r} value={r}>
                      {t(`recurrences.${r}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="task-location" label={t("fields.location")}>
                <Select name="place" defaultValue="">
                  <option value="">{t("anyLocation")}</option>
                  {(locations ?? []).map((l) => (
                    <optgroup key={l.id} label={l.name}>
                      <option value={`loc:${l.id}`}>{t("wholeProperty", { name: l.name })}</option>
                      {(departments ?? [])
                        // Only departments they work in or run: the database refuses the others.
                        .filter((d) => d.location_id === l.id && canOpenDepartment(ws, d))
                        .map((d) => (
                          <option key={d.id} value={`dept:${d.id}`}>
                            {`${l.name} · ${d.name}`}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </Select>
              </Field>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <SubmitButton>{t("create")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={`${base}?view=${view}`}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </div>
        </TintBox>
      ) : null}

      <LinkTabs tabs={tabs} label={t("title")} />

      <ListRows
        id="task-list"
        title={t(`views.${view}`)}
        count={visible.length}
        className="scroll-mt-24"
      >
        {visible.length === 0 ? (
          <EmptyState title={t(`empty.${view}`)} />
        ) : (
          visible.map((task) => {
            const row = taskRowView(task, now);
            const who = task.assignee_id
              ? displayName(people, task.assignee_id)
              : task.assigned_role_id
                ? t("anyone", { role: roleName.get(task.assigned_role_id) ?? "" })
                : t("unassigned");
            const meta = [
              row.late ? overdueLabel(row.late, tc) : null,
              who,
              task.location_id ? site.get(task.location_id) : null,
              task.due_at ? formatDateTime(task.due_at) : null,
              task.recurrence !== "none" ? t(`recurrences.${task.recurrence}`) : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <ListRow
                key={task.id}
                href={`${base}/${task.id}`}
                tone={row.tone}
                fullTitle
                title={task.title}
                meta={meta}
                status={
                  row.done
                    ? { label: t(`statuses.${task.status}`), tone: "neutral" }
                    : { label: t(`priorities.${task.priority}`), tone: row.pill }
                }
              />
            );
          })
        )}
      </ListRows>
    </div>
  );
}
