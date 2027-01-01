import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { ListRows } from "../../_hubs/list-rows";
import { BoxBody, OpenRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { FnbTabs } from "../../_hubs/fnb-tabs";
import { WordFilter } from "../../_hubs/word-filter";
import { createClient } from "@/lib/supabase/server";
import { listFormerPeople, listTeam } from "@/core/people";
import { ForbiddenError } from "@/core/permissions";
import { DepartmentLimit } from "@/components/department-limit";
import { kitchenBoards } from "@/core/kitchen-boards";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, londonToday } from "@/core/time";
import {
  buildPrepList,
  closePrepList,
  savePrepTask,
  setPrepTaskStatus,
} from "@/modules/fnb/actions";
import { PrepTick, TickMark } from "@/modules/fnb/components/prep-tick";
import { loadDepartments, loadPrepDay, loadPrepLibrary } from "@/modules/fnb/data";
import {
  PREP_PERIODS,
  PREP_UNITS,
  memberName,
  prepProgress,
  type PrepPeriod,
  type TaskStatus,
} from "@/modules/fnb/rules";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("fnb");
  return { title: t("prep.title") };
}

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
  const [t, tc] = await Promise.all([getTranslations("fnb"), getTranslations("common")]);
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/kitchen/prep`;
  const today = londonToday();

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("prep.title")} description={t("prep.description")} />
        <FnbTabs ws={ws} page="/kitchen/prep" />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const supabase = await createClient();
  const [boards, day, library, departments, team, former] = await Promise.all([
    kitchenBoards(ws, current.id),
    loadPrepDay(ws, supabase, current.id, today),
    mayManage ? loadPrepLibrary(ws, supabase, current.id) : Promise.resolve(null),
    mayManage ? loadDepartments(ws, supabase, current.id) : Promise.resolve([]),
    listTeam(ws),
    listFormerPeople(ws),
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

  const here = `${base}?period=${period}`;
  // "Add to prep list" here and on the Kitchen page opens the form by its address.
  const canAdd = manage && list !== null && !closed;
  const adding = canAdd && sp.new === "task";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("prep.title")}
        description={t("prep.description")}
        actions={
          manage ? (
            <>
              <Button asChild variant="secondary">
                <Link href={`${base}/library`}>{t("prep.library")}</Link>
              </Button>
              {canAdd && !adding ? (
                <Button asChild>
                  <Link href={`${here}&new=task#new-task`}>{t("prep.addTask")}</Link>
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      />
      <FnbTabs ws={ws} page="/kitchen/prep" />

      <WordFilter
        label={t("prep.periodsLabel")}
        options={PREP_PERIODS.map((p) => ({
          href: `${base}?period=${p}`,
          label: t(`periods.${p}`),
          active: p === period,
        }))}
      />

      {!boards.prep ? <DepartmentLimit area="prep" failed={boards.failed} /> : null}
      {day.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {!day.failed && !list ? (
        <EmptyState
          title={t("prep.noList")}
          body={manage ? t("prep.noListBody") : t("prep.noListStaff")}
          action={
            manage ? (
              activeItems > 0 ? (
                <ActionForm action={buildPrepList} className="mt-2 items-start">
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

      {adding ? (
        <TintBox
          heading="h2"
          id="new-task"
          title={t("prep.addTask")}
          tone="peach"
          className="scroll-mt-24"
        >
          <BoxBody>
            <ActionForm action={savePrepTask}>
              {hidden("orgSlug", slug)}
              {hidden("listId", list.id)}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="task-name" label={t("prep.taskName")}>
                  <Input name="name" required minLength={2} maxLength={120} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field id="task-qty" label={t("prep.quantity")} optionalLabel={t("optional")}>
                    <Input name="quantity" type="number" min={0} step="any" inputMode="decimal" />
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
                <Field id="task-person" label={t("prep.assignTo")} optionalLabel={t("optional")}>
                  <Select name="assignedTo" defaultValue="">
                    <option value="">{t("prep.nobody")}</option>
                    {team.map((p) => (
                      <option key={p.membershipId} value={p.membershipId}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="task-dept" label={t("prep.department")} optionalLabel={t("optional")}>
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
              <div className="flex flex-wrap gap-2">
                <SubmitButton size="md">{t("prep.add")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={here}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      {list ? (
        <ListRows
          tone="mauve"
          title={t("prep.title")}
          count={t("prep.progress", {
            done: progress.done,
            needed: progress.done + progress.open,
          })}
          description={
            closed ? t("prep.closedOn", { when: formatDateTime(list.closed_at) }) : undefined
          }
        >
          {tasks.length === 0 ? <EmptyState title={t("prep.noTasks")} /> : null}
          {tasks.map((task) => {
            const status = task.status as TaskStatus;
            const who = memberName([...team, ...former], task.assigned_to);
            const change = !closed && (boards.prep || (mine && task.assigned_to === mine));
            return (
              <li
                key={task.id}
                className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 px-5 py-1.5"
              >
                {change ? (
                  <PrepTick
                    orgSlug={slug}
                    taskId={task.id}
                    done={status === "done"}
                    label={t("prep.markAs", { name: task.name, status: t("statuses.done") })}
                  />
                ) : (
                  <TickMark done={status === "done"} />
                )}
                <p className="min-w-0 flex-1 basis-40 break-words">
                  <span className="font-semibold">{task.name}</span>{" "}
                  <span className="text-muted-foreground">
                    {task.quantity !== null
                      ? t("prep.par", {
                          quantity: Number(task.quantity),
                          unit: t(`units.${task.unit as (typeof PREP_UNITS)[number]}`),
                        })
                      : null}
                  </span>
                </p>
                <span className="text-muted-foreground">
                  {who || (task.assigned_to ? null : t("prep.nobodyYet"))}
                </span>
                {change ? (
                  <div className="flex flex-wrap gap-2" role="group" aria-label={task.name}>
                    {(["doing", "not_needed"] as const).map((s) => (
                      <ActionForm key={s} action={setPrepTaskStatus} hideSuccess>
                        {hidden("orgSlug", slug)}
                        {hidden("taskId", task.id)}
                        {hidden("status", status === s ? "to_do" : s)}
                        <SubmitButton
                          size="sm"
                          variant={status === s ? "ink" : "secondary"}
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
                ) : (
                  <Badge tone="neutral">{t(`statuses.${status}`)}</Badge>
                )}
              </li>
            );
          })}
          {canAdd ? (
            <OpenRow title={t("prep.close")}>
              <p className="text-muted-foreground mb-4 text-sm">{t("prep.closeHint")}</p>
              <ActionForm action={closePrepList}>
                {hidden("orgSlug", slug)}
                {hidden("listId", list.id)}
                <SubmitButton size="md" variant="secondary" className="self-start">
                  {t("prep.close")}
                </SubmitButton>
              </ActionForm>
            </OpenRow>
          ) : null}
        </ListRows>
      ) : null}
    </div>
  );
}
