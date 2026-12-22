import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FileText, Pencil } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { formatPence } from "@/core/money";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { departmentCover } from "@/core/department-kind";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatClock, formatDate, formatDateTime, londonToday } from "@/core/time";
import { eventsWorkspace } from "@/modules/events/access";
import {
  deleteTask,
  issueSheet,
  saveTask,
  setEventStatus,
  setFinalNumbers,
  setTaskDone,
} from "@/modules/events/actions";
import {
  MAX_READER_DEPARTMENTS,
  MAX_READER_PEOPLE,
  NEXT_STATUSES,
  STATUS_TONE,
  isClosed,
  sheetTotalPence,
  type SheetLine,
} from "@/modules/events/constants";
import {
  EVENT_COLUMNS,
  loadEditorLines,
  loadMenus,
  loadReaderOptions,
  loadReaders,
  type EventRow,
} from "@/modules/events/data";
import { EventsLimit } from "@/modules/events/components/events-limit";
import { MenuCard } from "@/modules/events/components/menu-card";
import { ReadersPicker } from "@/modules/events/components/readers-picker";
import { isReader } from "@/modules/events/reader-view";
import { isSaveWarning } from "@/modules/events/save-warnings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events");
  return { title: t("title") };
}

type Details = {
  contact_name: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  quoted_total_pence: number | null;
  deposit_pence: number | null;
  deposit_due_on: string | null;
  deposit_paid_on: string | null;
  sales_notes: string | null;
};
type Task = {
  id: string;
  title: string;
  due_on: string;
  assignee_id: string | null;
  done_at: string | null;
  done_by: string | null;
};

export default async function EventPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/events/[eventId]">) {
  const { orgSlug, eventId } = await params;
  const { saved, warning } = await searchParams;
  const signedIn = await getWorkspace(orgSlug);
  requireModule(signedIn, "events");
  if (!uuidSchema.safeParse(eventId).success) notFound();
  const t = await getTranslations("events");
  const slug = signedIn.organisation.slug;
  const base = `/app/${slug}/events`;
  const org = signedIn.organisation.id;
  // Which property the event is at is not known yet, so the first read asks "does this person run
  // events anywhere?" (RLS answers for this event); the screen uses the event's own property.
  const cover = await departmentCover(signedIn);
  const { ws } = eventsWorkspace(signedIn, cover, null);
  const managesAny = can(ws, "events.manage");
  const writesAny = managesAny || can(ws, "events.sheets");
  // Readers (no events permission) only ever see the issued sheet: send them there before any
  // query for tasks, rooms or working data.
  if (
    isReader({
      manager: managesAny,
      sheets: can(ws, "events.sheets"),
      view: can(ws, "events.view"),
      menu: can(ws, "events.menu"),
    })
  ) {
    redirect(`${base}/${eventId}/sheet`);
  }

  const supabase = await createClient();
  const [
    { data: row },
    { data: taskRows },
    { data: versions },
    details,
    lines,
    writerLines,
    people,
    readers,
    readerOptions,
    menuList,
  ] = await Promise.all([
    supabase
      .from("ev_events")
      .select(EVENT_COLUMNS)
      .eq("id", eventId)
      .eq("organisation_id", org)
      .maybeSingle(),
    supabase
      .from("ev_tasks")
      .select("id, title, due_on, assignee_id, done_at, done_by")
      .eq("event_id", eventId)
      .eq("organisation_id", org)
      .order("due_on")
      .order("id"),
    supabase
      .from("ev_sheet_versions")
      .select("version, change_note, issued_by, issued_at")
      .eq("event_id", eventId)
      .eq("organisation_id", org)
      .order("version", { ascending: false }),
    managesAny
      ? supabase
          .from("ev_event_details")
          .select(
            "contact_name, company, phone, email, quoted_total_pence, deposit_pence, deposit_due_on, deposit_paid_on, sales_notes",
          )
          .eq("event_id", eventId)
          .eq("organisation_id", org)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    managesAny
      ? supabase
          .from("ev_sheet_lines")
          .select("section, at_time, description, quantity, unit_price_pence, notes")
          .eq("event_id", eventId)
          .eq("organisation_id", org)
          .order("position")
      : Promise.resolve({ data: null, error: null }),
    // A writer only needs the number of lines (the loader leaves prices out for them anyway).
    !managesAny && writesAny
      ? loadEditorLines(supabase, org, eventId).then(({ lines: l, failed }) => ({
          count: l.length,
          failed,
        }))
      : Promise.resolve({ count: 0, failed: false }),
    listPeople(ws),
    writesAny ? loadReaders(supabase, org, eventId) : Promise.resolve(null),
    writesAny ? loadReaderOptions(supabase, org, eventId) : Promise.resolve(null),
    loadMenus(supabase, org, eventId),
  ]);
  if (!row) notFound();
  const e = row as EventRow;
  const { ws: here, limited } = eventsWorkspace(signedIn, cover, e.location_id);
  const manager = can(here, "events.manage");
  // Sheet writers edit the working sheet but never see prices or organiser details.
  const writer = manager || can(here, "events.sheets");
  const canAttachMenu = manager || can(here, "events.menu");
  const [{ data: location }, { data: space }] = await Promise.all([
    supabase.from("locations").select("name").eq("id", e.location_id).maybeSingle(),
    e.space_id
      ? supabase.from("ev_spaces").select("name").eq("id", e.space_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const d = (details.data ?? null) as Details | null;
  const draft = (lines.data ?? []) as SheetLine[];
  const sheetLoadFailed = manager ? Boolean(lines.error) : writerLines.failed;
  const draftCount = manager ? draft.length : writerLines.count;
  const tasks = (taskRows ?? []) as Task[];
  const closed = isClosed(e.status);
  const today = londonToday();
  const me = ws.user.id;

  const sameDay = formatDate(e.starts_at) === formatDate(e.ends_at);
  const facts: [string, string | null][] = [
    [
      t("issued.when"),
      sameDay
        ? t("issued.whenSameDay", {
            date: formatDate(e.starts_at),
            from: formatClock(e.starts_at),
            to: formatClock(e.ends_at),
          })
        : t("issued.whenRange", {
            from: formatDateTime(e.starts_at),
            to: formatDateTime(e.ends_at),
          }),
    ],
    [t("form.room"), space?.name ?? null],
    [t("form.type"), t(`types.${e.event_type}`)],
    [t("form.guests"), String(e.guests)],
    [t("finalNumbers"), e.final_guests !== null ? String(e.final_guests) : null],
    [t("form.numbersDue"), e.final_numbers_due ? formatDate(e.final_numbers_due) : null],
    [t("form.layout"), e.layout ? t(`layouts.${e.layout}`) : null],
    [t("form.coordinator"), e.coordinator_id ? displayName(people, e.coordinator_id) : null],
  ];
  const money: [string, string | null][] = d
    ? [
        [t("form.contactName"), d.contact_name],
        [t("form.company"), d.company],
        [t("form.phone"), d.phone],
        [t("form.email"), d.email],
        [
          t("form.quoted"),
          d.quoted_total_pence !== null ? formatPence(d.quoted_total_pence) : null,
        ],
        [t("form.deposit"), d.deposit_pence !== null ? formatPence(d.deposit_pence) : null],
        [t("form.depositDue"), d.deposit_due_on ? formatDate(d.deposit_due_on) : null],
        [t("form.depositPaid"), d.deposit_paid_on ? formatDate(d.deposit_paid_on) : null],
        [t("sheetTotal"), draft.length ? formatPence(sheetTotalPence(draft)) : null],
      ]
    : [];
  const visibleMoney = money.filter(([, v]) => v);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        eyebrow={location?.name}
        title={e.title}
        actions={
          <div className="flex flex-wrap gap-2">
            {e.sheet_version > 0 ? (
              <Button asChild variant="secondary">
                <Link href={`${base}/${e.id}/sheet`}>
                  <FileText aria-hidden />
                  {t("viewSheet")}
                </Link>
              </Button>
            ) : null}
            {writer && !manager && !closed ? (
              <Button asChild variant="secondary">
                <Link href={`${base}/${e.id}/sheet/edit`}>
                  <Pencil aria-hidden />
                  {t("sheet.editLink")}
                </Link>
              </Button>
            ) : null}
            {manager && !closed ? (
              <Button asChild variant="secondary">
                <Link href={`${base}/${e.id}/edit`}>
                  <Pencil aria-hidden />
                  {t("edit")}
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />
      {limited ? <EventsLimit failed={cover.failed} /> : null}
      {saved ? <Alert tone="success">{t("saved")}</Alert> : null}
      {saved && isSaveWarning(warning) ? (
        <Alert tone="warning">{t(`warnings.${warning}`)}</Alert>
      ) : null}

      <Card>
        <CardContent className="flex flex-col gap-4 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[e.status]}>{t(`statuses.${e.status}`)}</Badge>
            {e.status === "cancelled" && e.cancelled_reason ? (
              <span className="text-sm">
                {t("cancelledBecause", { reason: e.cancelled_reason })}
              </span>
            ) : null}
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {facts
              .filter(([, v]) => v)
              .map(([label, value]) => (
                <div key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
          </dl>
          {e.team_notes ? (
            <div className="text-sm">
              <p className="text-muted-foreground">{t("form.teamNotes")}</p>
              <p className="whitespace-pre-line">{e.team_notes}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {manager ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("statusTitle")}</CardTitle>
            <CardDescription>{t(`statusHint.${e.status}`)}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              {NEXT_STATUSES[e.status]
                .filter((s) => s !== "cancelled")
                .map((s) => (
                  <ActionForm key={s} action={setEventStatus}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="eventId" value={e.id} />
                    <input type="hidden" name="status" value={s} />
                    <SubmitButton
                      size="sm"
                      className="h-11 sm:h-9"
                      variant={s === "confirmed" || s === "completed" ? "primary" : "secondary"}
                    >
                      {t(`moveTo.${s}`)}
                    </SubmitButton>
                  </ActionForm>
                ))}
            </div>
            {NEXT_STATUSES[e.status].includes("cancelled") ? (
              <details className="border-border rounded-md border p-3">
                <summary className="cursor-pointer text-sm font-medium">
                  {t("cancel.title")}
                </summary>
                <ActionForm action={setEventStatus} className="mt-3">
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="eventId" value={e.id} />
                  <input type="hidden" name="status" value="cancelled" />
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="cancel-reason">{t("cancel.reason")}</Label>
                    <Textarea
                      id="cancel-reason"
                      name="reason"
                      required
                      minLength={3}
                      maxLength={500}
                      rows={2}
                    />
                  </div>
                  <p className="text-muted-foreground text-xs">{t("cancel.hint")}</p>
                  <SubmitButton size="sm" variant="destructive" className="h-11 self-start sm:h-9">
                    {t("cancel.confirm")}
                  </SubmitButton>
                </ActionForm>
              </details>
            ) : null}
            {!closed ? (
              <ActionForm action={setFinalNumbers}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="eventId" value={e.id} />
                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="final-guests">{t("finalNumbers")}</Label>
                    <Input
                      id="final-guests"
                      name="finalGuests"
                      inputMode="numeric"
                      className="w-32"
                      defaultValue={e.final_guests ?? ""}
                    />
                  </div>
                  <SubmitButton size="sm" className="h-11 sm:h-9" variant="secondary">
                    {t("saveFinalNumbers")}
                  </SubmitButton>
                </div>
              </ActionForm>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {manager ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("form.organiser")}</CardTitle>
            <CardDescription>{t("organiserPrivate")}</CardDescription>
          </CardHeader>
          <CardContent>
            {visibleMoney.length ? (
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {visibleMoney.map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-medium break-words">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-muted-foreground text-sm">{t("noOrganiser")}</p>
            )}
            {d?.sales_notes ? (
              <div className="mt-4 text-sm">
                <p className="text-muted-foreground">{t("form.salesNotes")}</p>
                <p className="whitespace-pre-line">{d.sales_notes}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("sheet.title")}</CardTitle>
          <CardDescription>
            {e.sheet_version > 0
              ? t("sheet.issuedVersion", {
                  version: e.sheet_version,
                  date: formatDateTime(e.sheet_issued_at),
                })
              : t("sheet.notIssued")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {manager && e.sheet_changed_at && e.sheet_version > 0 ? (
            <Alert tone="warning">{t("sheet.changedSince")}</Alert>
          ) : null}
          {writer ? (
            <p className="text-sm">
              {sheetLoadFailed
                ? t("sheet.loadError")
                : t("sheet.draftCount", { count: draftCount })}{" "}
              {!closed ? (
                <Link className="font-medium underline" href={`${base}/${e.id}/sheet/edit`}>
                  {t("sheet.edit")}
                </Link>
              ) : null}
            </p>
          ) : null}
          {manager && e.status === "confirmed" && draft.length > 0 ? (
            <ActionForm action={issueSheet}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="eventId" value={e.id} />
              {e.sheet_version > 0 ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="issue-note">{t("sheet.changeNote")}</Label>
                  <Input id="issue-note" name="note" required maxLength={500} />
                </div>
              ) : null}
              <p className="text-muted-foreground text-xs">{t("sheet.issueHint")}</p>
              <SubmitButton size="sm" className="h-11 self-start sm:h-9">
                {e.sheet_version > 0 ? t("sheet.issueNew") : t("sheet.issue")}
              </SubmitButton>
            </ActionForm>
          ) : manager && e.status !== "confirmed" && !closed ? (
            <p className="text-muted-foreground text-sm">{t("sheet.confirmFirst")}</p>
          ) : null}
          {versions?.length ? (
            <ul className="divide-border divide-y text-sm">
              {versions.map((v) => (
                <li key={v.version} className="flex flex-wrap items-baseline gap-x-3 py-2">
                  <Link
                    className="font-medium underline"
                    href={`${base}/${e.id}/sheet?v=${v.version}`}
                  >
                    {t("sheet.versionN", { version: v.version })}
                  </Link>
                  <span className="text-muted-foreground">
                    {[formatDateTime(v.issued_at), displayName(people, v.issued_by)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {v.change_note ? <span className="w-full">{v.change_note}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      {menuList.menus.length > 0 || menuList.failed || canAttachMenu ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("menu.title")}</CardTitle>
            <CardDescription>{t("menu.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <MenuCard
              orgSlug={slug}
              orgId={org}
              eventId={e.id}
              userId={me}
              menus={menuList.menus.map((m) => ({
                id: m.id,
                version: m.version,
                file_name: m.file_name,
                size_bytes: m.size_bytes,
                uploaded_by: m.uploaded_by,
                uploaded_label: displayName(people, m.uploaded_by),
                withdrawn_at: m.withdrawn_at,
              }))}
              canAttach={canAttachMenu}
              canWithdrawAny={manager}
              closed={closed}
              failed={menuList.failed}
            />
          </CardContent>
        </Card>
      ) : null}

      {writer && readers && readerOptions ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("readers.title")}</CardTitle>
            <CardDescription>{t("readers.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            {readers.failed || readerOptions.failed ? (
              <Alert tone="danger">{t("readers.loadError")}</Alert>
            ) : e.status === "cancelled" ? (
              <p className="text-muted-foreground text-sm">{t("readers.cancelled")}</p>
            ) : (
              <ReadersPicker
                orgSlug={slug}
                eventId={e.id}
                options={readerOptions.options}
                initialDepartments={readers.departmentIds}
                initialPeople={readers.userIds}
                labels={{
                  departments: t("readers.departments"),
                  people: t("readers.people"),
                  departmentUnavailable: t("readers.departmentUnavailable"),
                  personUnavailable: t("readers.personUnavailable"),
                  searchLabel: t("readers.searchLabel"),
                  searchPlaceholder: t("readers.searchPlaceholder"),
                  departmentFilter: t("readers.departmentFilter"),
                  allDepartments: t("readers.allDepartments"),
                  noPeople: t("readers.noPeople"),
                  noDepartments: t("readers.noDepartments"),
                  limits: t("readers.limits", {
                    departments: MAX_READER_DEPARTMENTS,
                    people: MAX_READER_PEOPLE,
                  }),
                  save: t("readers.save"),
                  selectedTemplate: t.raw("readers.selected") as string,
                }}
              />
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("tasks.title")}</CardTitle>
          {!manager ? <CardDescription>{t("tasks.yours")}</CardDescription> : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {tasks.length ? (
            <ul className="divide-border divide-y">
              {tasks.map((task) => {
                const overdue = !task.done_at && task.due_on < today;
                const canTick = manager || task.assignee_id === me;
                return (
                  <li key={task.id} className="flex flex-wrap items-center gap-3 py-2">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span
                        className={
                          task.done_at ? "text-muted-foreground line-through" : "font-medium"
                        }
                      >
                        {task.title}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {[
                          t("tasks.due", { date: formatDate(task.due_on) }),
                          task.assignee_id
                            ? displayName(people, task.assignee_id)
                            : t("tasks.nobody"),
                          task.done_at
                            ? t("tasks.doneBy", {
                                name: displayName(people, task.done_by) || "—",
                                date: formatDateTime(task.done_at),
                              })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    {overdue ? <Badge tone="danger">{t("tasks.overdue")}</Badge> : null}
                    {canTick && e.status !== "cancelled" ? (
                      <ActionForm action={setTaskDone}>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="taskId" value={task.id} />
                        <input type="hidden" name="done" value={task.done_at ? "0" : "1"} />
                        <SubmitButton
                          size="sm"
                          className="h-11 sm:h-9"
                          variant={task.done_at ? "ghost" : "secondary"}
                        >
                          {task.done_at ? t("tasks.reopen") : t("tasks.markDone")}
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                    {manager && !task.done_at && !closed ? (
                      <ActionForm action={deleteTask}>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="taskId" value={task.id} />
                        <SubmitButton size="sm" className="h-11 sm:h-9" variant="ghost">
                          {t("tasks.delete")}
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("tasks.none")}</p>
          )}
          {manager && !closed ? (
            <ActionForm action={saveTask} className="border-border border-t pt-4">
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="eventId" value={e.id} />
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-2 sm:col-span-3">
                  <Label htmlFor="task-title">{t("tasks.newTitle")}</Label>
                  <Input id="task-title" name="title" required minLength={2} maxLength={200} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="task-due">{t("tasks.dueOn")}</Label>
                  <Input
                    id="task-due"
                    name="dueOn"
                    type="date"
                    required
                    defaultValue={
                      formatDateIso(e.starts_at) < today ? today : formatDateIso(e.starts_at)
                    }
                  />
                </div>
                <div className="flex flex-col gap-2 sm:col-span-2">
                  <Label htmlFor="task-owner">{t("tasks.owner")}</Label>
                  <Select id="task-owner" name="assigneeId" defaultValue="">
                    <option value="">{t("tasks.nobody")}</option>
                    {people.map((p) => (
                      <option key={p.userId} value={p.userId}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <SubmitButton size="sm" variant="secondary" className="h-11 self-start sm:h-9">
                {t("tasks.add")}
              </SubmitButton>
            </ActionForm>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

/** The London date (YYYY-MM-DD) of a timestamp. */
function formatDateIso(iso: string): string {
  const [dd, mm, yyyy] = formatDate(iso).split("/");
  return `${yyyy}-${mm}-${dd}`;
}
