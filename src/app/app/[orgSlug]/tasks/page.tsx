import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Plus, Repeat, SquareCheckBig } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SettingsNav } from "@/components/app-shell/settings-nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, nowMs } from "@/core/time";
import { createTask } from "@/modules/tasks/actions";
import { WorkflowTabs } from "@/components/app-shell/section-tabs";
import { getCurrentProperty } from "@/core/properties";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("tasks");
  return { title: t("title") };
}

const PRIORITY_TONE = {
  low: "neutral",
  normal: "info",
  high: "warning",
  urgent: "danger",
} as const;

export default async function TasksPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/tasks">) {
  const { orgSlug } = await params;
  const { view: viewParam } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "tasks");
  const t = await getTranslations("tasks");
  const manager = can(ws, "tasks.manage");
  const view = viewParam === "done" ? "done" : viewParam === "team" && manager ? "team" : "mine";
  const base = `/app/${ws.organisation.slug}/tasks`;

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
    supabase
      .from("roles")
      .select("id, name")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("locations")
      .select("id, name")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("departments")
      .select("id, name, location_id")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name"),
  ]);
  const myRole = ws.role.id;
  const visible = (tasks ?? []).filter((task) =>
    view === "mine" ? task.assignee_id === ws.user.id || task.assigned_role_id === myRole : true,
  );
  const roleName = new Map((roles ?? []).map((r) => [r.id, r.name]));
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const now = nowMs();

  const tabs = [
    { href: `${base}?view=mine`, label: t("views.mine") },
    ...(manager ? [{ href: `${base}?view=team`, label: t("views.team") }] : []),
    { href: `${base}?view=done`, label: t("views.done") },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={t("description")}
      />
      <WorkflowTabs ws={ws} />
      {tasksError ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}

      <details className="group bg-surface border-border rounded-lg border shadow-md">
        <summary className="flex cursor-pointer list-none items-center gap-2 p-5 font-semibold [&::-webkit-details-marker]:hidden">
          <Plus className="size-5" aria-hidden />
          {t("newTask")}
        </summary>
        <div className="border-border border-t p-5">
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
                      .filter((d) => d.location_id === l.id)
                      .map((d) => (
                        <option key={d.id} value={`dept:${d.id}`}>
                          {`${l.name} · ${d.name}`}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            <SubmitButton className="sm:col-span-2 sm:justify-self-start">
              {t("create")}
            </SubmitButton>
          </ActionForm>
        </div>
      </details>

      <SettingsNav items={tabs.map((tab) => ({ ...tab, exact: true }))} label={t("title")} />

      <Card>
        <CardHeader>
          <CardTitle>{t(`views.${view}`)}</CardTitle>
        </CardHeader>
        <CardContent>
          {visible.length === 0 ? (
            <EmptyState icon={SquareCheckBig} title={t(`empty.${view}`)} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {visible.map((task) => {
                const overdue =
                  task.status === "open" && task.due_at && new Date(task.due_at).getTime() < now;
                const who = task.assignee_id
                  ? displayName(people, task.assignee_id)
                  : task.assigned_role_id
                    ? t("anyone", { role: roleName.get(task.assigned_role_id) ?? "" })
                    : t("unassigned");
                return (
                  <li key={task.id}>
                    <Link
                      href={`${base}/${task.id}`}
                      className="hover:bg-background -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span
                          className={
                            task.status !== "open"
                              ? "text-muted-foreground font-semibold line-through"
                              : "font-semibold"
                          }
                        >
                          {task.title}
                        </span>
                        <span className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-sm">
                          {who}
                          {task.location_id ? <span>· {site.get(task.location_id)}</span> : null}
                          {task.due_at ? (
                            <span className={overdue ? "text-danger font-medium" : undefined}>
                              · {formatDateTime(task.due_at)}
                            </span>
                          ) : null}
                          {task.recurrence !== "none" ? (
                            <span className="inline-flex items-center gap-1">
                              · <Repeat className="size-3.5" aria-hidden />
                              {t(`recurrences.${task.recurrence}`)}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      {overdue ? <Badge tone="danger">{t("overdue")}</Badge> : null}
                      <Badge
                        tone={
                          PRIORITY_TONE[task.priority as keyof typeof PRIORITY_TONE] ?? "neutral"
                        }
                      >
                        {t(`priorities.${task.priority}`)}
                      </Badge>
                      <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
