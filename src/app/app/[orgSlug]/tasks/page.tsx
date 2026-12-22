import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, Plus, SquareCheckBig } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { HeroCard } from "@/components/ui/hero-card";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { LinkTabs } from "@/components/ui/link-tabs";
import { SectionHeading } from "@/components/ui/section-heading";
import { queueFigures } from "@/core/hero-figures";
import { overdueLabel } from "@/core/late-by";
import { taskRowView } from "@/modules/tasks/row-view";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { canOpenDepartment } from "@/core/department-access";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, formatLongDate, nowMs } from "@/core/time";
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
  // The hero counts the "Mine" list exactly as shown (open tasks only; that list has no row limit).
  const hero = queueFigures(visible, (task) => taskRowView(task, now).overdue);
  const heroTarget = hero.firstUrgent;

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
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("title")}
        description={t("description")}
      />
      {tasksError ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}
      {view === "mine" && !tasksError ? (
        <HeroCard
          title={t("hero.title")}
          value={hero.count}
          pill={
            hero.urgent
              ? { label: t("hero.overdue", { count: hero.urgent }), tone: "danger" }
              : undefined
          }
          zeroNote={t("hero.none")}
          href={heroTarget ? `${base}/${heroTarget.id}` : "#task-list"}
          linkLabel={heroTarget ? t("hero.linkOverdue") : t("hero.linkList")}
        />
      ) : null}

      {/* Opened by "+ New › Task" in the header (Phase A3). */}
      <details
        id="new-task"
        open={newParam === "task"}
        className="group bg-surface shadow-card scroll-mt-24 rounded-[20px] border border-(--card-edge)"
      >
        <summary className="text-primary flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-[20px] px-5 py-3 font-semibold [&::-webkit-details-marker]:hidden">
          <Plus className="size-5" aria-hidden />
          {t("newTask")}
        </summary>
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
            <SubmitButton className="sm:col-span-2 sm:justify-self-start">
              {t("create")}
            </SubmitButton>
          </ActionForm>
        </div>
      </details>

      <LinkTabs tabs={tabs} label={t("title")} />

      <section
        id="task-list"
        aria-labelledby="task-list-title"
        className="flex scroll-mt-24 flex-col gap-3"
      >
        <SectionHeading id="task-list-title" title={t(`views.${view}`)} />
        {visible.length === 0 ? (
          <EmptyState icon={SquareCheckBig} title={t(`empty.${view}`)} />
        ) : (
          <ListRows>
            {visible.map((task) => {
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
                  icon={row.done ? CheckCircle2 : SquareCheckBig}
                  tone={row.tone}
                  fullTitle
                  title={task.title}
                  meta={meta}
                  className={row.overdue ? "bg-danger/8" : undefined}
                  status={
                    row.done
                      ? { label: t(`statuses.${task.status}`), tone: "neutral" }
                      : { label: t(`priorities.${task.priority}`), tone: row.pill }
                  }
                />
              );
            })}
          </ListRows>
        )}
      </section>
    </div>
  );
}
