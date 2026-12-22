import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ClipboardList, ListChecks, Lock } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { SectionHeading } from "@/components/ui/section-heading";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { ForbiddenError } from "@/core/permissions";
import { DepartmentLimit } from "@/components/department-limit";
import { kitchenBoards } from "@/core/kitchen-boards";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, formatLongDate, londonToday } from "@/core/time";
import {
  buildPrepList,
  closePrepList,
  savePrepTask,
  setPrepTaskStatus,
} from "@/modules/fnb/actions";
import { loadDepartments, loadPrepDay, loadPrepLibrary } from "@/modules/fnb/data";
import {
  PREP_PERIODS,
  PREP_UNITS,
  memberName,
  prepProgress,
  type PrepPeriod,
} from "@/modules/fnb/rules";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("fnb");
  return { title: t("prep.title") };
}

const STATUS_TONE = {
  to_do: "neutral",
  doing: "info",
  done: "success",
  not_needed: "draft",
} as const;

/**
 * Today's kitchen prep list for the selected property, one list per service. Staff tick tasks
 * off; managers build the list from the prep items (par levels), add lines and close it.
 */
export default async function PrepPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/kitchen/prep">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  const mayManage = can(ws, "fnb.prep_manage");
  if (!mayManage && !can(ws, "fnb.prep")) throw new ForbiddenError("fnb.prep");
  const t = await getTranslations("fnb");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/kitchen/prep`;
  const today = londonToday();

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("prep.title")} description={t("prep.description")} />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const supabase = await createClient();
  const [boards, day, library, departments, team] = await Promise.all([
    kitchenBoards(ws, current.id),
    loadPrepDay(ws, supabase, current.id, today),
    mayManage ? loadPrepLibrary(ws, supabase, current.id) : Promise.resolve(null),
    mayManage ? loadDepartments(ws, supabase, current.id) : Promise.resolve([]),
    listTeam(ws),
  ]);
  // Prep is the kitchen's to change; others read the list and mark what was given to them.
  const manage = mayManage && boards.prep;
  const mine = can(ws, "fnb.prep")
    ? team.find((p) => p.userId === ws.user.id)?.membershipId
    : undefined;

  // A link from the Action Centre names a list; otherwise the first list today, else all day.
  const linked = day.lists.find((l) => l.id === sp.list);
  const period: PrepPeriod =
    linked?.period ??
    (PREP_PERIODS.includes(sp.period as PrepPeriod) ? (sp.period as PrepPeriod) : null) ??
    day.lists[0]?.period ??
    "all_day";
  const list = day.lists.find((l) => l.period === period) ?? null;
  const tasks = list ? day.tasks.filter((x) => x.list_id === list.id) : [];
  const progress = prepProgress(tasks);
  const closed = Boolean(list?.closed_at);
  const activeItems = library?.items.filter((i) => !i.archived_at).length ?? 0;
  const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("prep.title")}
        description={t("prep.description")}
        actions={
          manage ? (
            <Button asChild variant="secondary">
              <Link href={`${base}/library`}>
                <ClipboardList aria-hidden />
                {t("prep.library")}
              </Link>
            </Button>
          ) : undefined
        }
      />

      <LinkTabs
        label={t("prep.periodsLabel")}
        tabs={PREP_PERIODS.map((p) => ({
          href: p === "all_day" ? `${base}?period=all_day` : `${base}?period=${p}`,
          label: t(`periods.${p}`),
          active: p === period,
        }))}
      />

      {!boards.prep ? <DepartmentLimit area="prep" failed={boards.failed} /> : null}
      {day.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {!day.failed && !list ? (
        <EmptyState
          icon={ListChecks}
          title={t("prep.noList")}
          body={manage ? t("prep.noListBody") : t("prep.noListStaff")}
          action={
            manage ? (
              activeItems > 0 ? (
                <ActionForm action={buildPrepList} className="items-center">
                  {hidden("orgSlug", slug)}
                  {hidden("locationId", current.id)}
                  {hidden("date", today)}
                  {hidden("period", period)}
                  <SubmitButton size="md">{t("prep.build")}</SubmitButton>
                  <p className="text-muted-foreground text-sm">{t("prep.buildHint")}</p>
                </ActionForm>
              ) : (
                <Button asChild>
                  <Link href={`${base}/library`}>{t("prep.addItem")}</Link>
                </Button>
              )
            ) : undefined
          }
        />
      ) : null}

      {list ? (
        <>
          <Card>
            <CardContent className="flex flex-col gap-3 pt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-lg font-bold">
                  {t("prep.progress", {
                    done: progress.done,
                    needed: progress.done + progress.open,
                  })}
                </p>
                {closed ? (
                  <Badge tone="draft">
                    <Lock aria-hidden className="size-3.5" />
                    {t("prep.closedOn", { when: formatDateTime(list.closed_at) })}
                  </Badge>
                ) : null}
              </div>
              <div
                role="progressbar"
                aria-label={t("prep.progressLabel")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress.percent}
                className="bg-surface-muted h-2.5 overflow-hidden rounded-full"
              >
                <div className="bg-primary h-full" style={{ width: `${progress.percent}%` }} />
              </div>
            </CardContent>
          </Card>

          <section aria-labelledby="prep-tasks" className="flex flex-col gap-3">
            <SectionHeading id="prep-tasks" icon={ListChecks} title={t("prep.tasks")} />
            {tasks.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("prep.noTasks")}</p>
            ) : (
              <ul className="border-border bg-surface divide-border divide-y rounded-2xl border">
                {tasks.map((task) => {
                  const status = task.status as keyof typeof STATUS_TONE;
                  const who = memberName(team, task.assigned_to);
                  return (
                    <li
                      key={task.id}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <p className="font-semibold">{task.name}</p>
                        <p className="text-muted-foreground text-sm">
                          {task.quantity !== null
                            ? t("prep.par", {
                                quantity: Number(task.quantity),
                                unit: t(`units.${task.unit as (typeof PREP_UNITS)[number]}`),
                              })
                            : null}
                          {who ? ` · ${t("prep.assigned", { name: who })}` : null}
                        </p>
                      </div>
                      {closed || !(boards.prep || (mine && task.assigned_to === mine)) ? (
                        <Badge tone={STATUS_TONE[status]}>{t(`statuses.${status}`)}</Badge>
                      ) : (
                        <div className="flex flex-wrap gap-2" role="group" aria-label={task.name}>
                          {(["doing", "done", "not_needed"] as const).map((s) => (
                            <ActionForm key={s} action={setPrepTaskStatus} hideSuccess>
                              {hidden("orgSlug", slug)}
                              {hidden("taskId", task.id)}
                              {hidden("status", status === s ? "to_do" : s)}
                              <SubmitButton
                                size="sm"
                                variant={status === s ? "primary" : "secondary"}
                                aria-pressed={status === s}
                                aria-label={t("prep.markAs", {
                                  name: task.name,
                                  status: t(`statuses.${s}`),
                                })}
                              >
                                {t(`statuses.${s}`)}
                              </SubmitButton>
                            </ActionForm>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {manage && !closed ? (
            <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
              <Card>
                <CardContent className="pt-6">
                  <h2 className="mb-4 text-base font-bold">{t("prep.addTask")}</h2>
                  <ActionForm action={savePrepTask}>
                    {hidden("orgSlug", slug)}
                    {hidden("listId", list.id)}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field id="task-name" label={t("prep.taskName")}>
                        <Input name="name" required minLength={2} maxLength={120} />
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field
                          id="task-qty"
                          label={t("prep.quantity")}
                          optionalLabel={t("optional")}
                        >
                          <Input
                            name="quantity"
                            type="number"
                            min={0}
                            step="any"
                            inputMode="decimal"
                          />
                        </Field>
                        <Field id="task-unit" label={t("prep.unit")}>
                          <Select name="unit" defaultValue="each">
                            {PREP_UNITS.map((u) => (
                              <option key={u} value={u}>
                                {t(`units.${u}`)}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                      <Field
                        id="task-person"
                        label={t("prep.assignTo")}
                        optionalLabel={t("optional")}
                      >
                        <Select name="assignedTo" defaultValue="">
                          <option value="">{t("prep.nobody")}</option>
                          {team.map((p) => (
                            <option key={p.membershipId} value={p.membershipId}>
                              {p.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field
                        id="task-dept"
                        label={t("prep.department")}
                        optionalLabel={t("optional")}
                      >
                        <Select name="departmentId" defaultValue="">
                          <option value="">{t("prep.anyDepartment")}</option>
                          {departments.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                    <SubmitButton size="md" className="self-start">
                      {t("prep.add")}
                    </SubmitButton>
                  </ActionForm>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex flex-col gap-3 pt-6">
                  <h2 className="text-base font-bold">{t("prep.close")}</h2>
                  <p className="text-muted-foreground text-sm">{t("prep.closeHint")}</p>
                  <ActionForm action={closePrepList}>
                    {hidden("orgSlug", slug)}
                    {hidden("listId", list.id)}
                    <SubmitButton size="md" variant="secondary" className="self-start">
                      <Lock aria-hidden />
                      {t("prep.close")}
                    </SubmitButton>
                  </ActionForm>
                </CardContent>
              </Card>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
