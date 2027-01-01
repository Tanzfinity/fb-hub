import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { ActionRow, BoxBody, FACT_UNDER, FactRows, OpenRow } from "@/components/ui/open-row";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow } from "@/components/ui/list-row";
import { ListRows } from "../../_hubs/list-rows";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { formatPence } from "@/core/money";
import { displayName, listPeople, listPeopleEver } from "@/core/people";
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
  setHold,
  setTaskDone,
} from "@/modules/events/actions";
import {
  MAX_READER_DEPARTMENTS,
  MAX_READER_PEOPLE,
  NEXT_STATUSES,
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
import { NotPublicNote } from "@/components/app-shell/demo-note";
import { DocumentsTab } from "@/modules/events/documents/components/documents-tab";
import { loadDocuments, loadDrafts } from "@/modules/events/documents/data";
import { InvoicesTab } from "@/modules/events/invoices/components/invoices-tab";
import { loadBookingInvoices, loadInvoiceDrafts } from "@/modules/events/invoices/data";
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
  const { saved, warning, tab: wantedTab } = await searchParams;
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
      invoices: can(ws, "events.invoices"),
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
    everyone,
    readers,
    readerOptions,
    menuList,
  ] = await Promise.all([
    loaded(
      supabase
        .from("ev_events")
        .select(EVENT_COLUMNS)
        .eq("id", eventId)
        .eq("organisation_id", org)
        .maybeSingle(),
    ),
    loaded(
      supabase
        .from("ev_tasks")
        .select("id, title, due_on, assignee_id, done_at, done_by")
        .eq("event_id", eventId)
        .eq("organisation_id", org)
        .order("due_on")
        .order("id"),
    ),
    loaded(
      supabase
        .from("ev_sheet_versions")
        .select("version, change_note, issued_by, issued_at")
        .eq("event_id", eventId)
        .eq("organisation_id", org)
        .order("version", { ascending: false }),
    ),
    loaded(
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
    ),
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
    listPeopleEver(ws),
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
  // People who work with invoices also read what was agreed, and change none of it.
  const invoicer = can(here, "events.invoices");
  const canAttachMenu = manager || can(here, "events.menu");
  const [{ data: location }, { data: space }] = await Promise.all([
    loaded(supabase.from("locations").select("name").eq("id", e.location_id).maybeSingle()),
    loaded(
      e.space_id
        ? supabase.from("ev_spaces").select("name").eq("id", e.space_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ),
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
    [t("hold.label"), e.hold_until ? formatDate(e.hold_until) : null],
    [t("form.layout"), e.layout ? t(`layouts.${e.layout}`) : null],
    [t("form.coordinator"), e.coordinator_id ? displayName(everyone, e.coordinator_id) : null],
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

  const late = tasks.filter((x) => !x.done_at && x.due_on < today).length;
  const sheetWord = !manager
    ? null
    : e.status === "confirmed" && e.sheet_version === 0
      ? t("sheetNotIssued")
      : e.sheet_changed_at && e.sheet_version > 0
        ? t("sheetChanged")
        : null;
  const showMenu = menuList.menus.length > 0 || menuList.failed || canAttachMenu;
  const showReaders = Boolean(writer && readers && readerOptions);
  const eventPage = `${base}/${e.id}`;
  const tabs = [
    { key: "overview", label: t("tabs.overview") },
    { key: "sheet", label: t("sheet.title") },
    ...(showMenu || showReaders
      ? [{ key: "menu", label: showReaders ? t("tabs.menu") : t("menu.title") }]
      : []),
    ...(manager || invoicer
      ? [
          { key: "documents", label: t("documents.title") },
          { key: "invoices", label: t("invoices.tab.title") },
        ]
      : []),
    { key: "tasks", label: t("tasks.title") },
  ];
  const tab = tabs.find((x) => x.key === wantedTab)?.key ?? "overview";
  const [sent, drafts] =
    tab === "documents"
      ? await Promise.all([loadDocuments(supabase, org, e.id), loadDrafts(supabase, org, e.id)])
      : [null, null];
  const [billed, billDrafts] =
    tab === "invoices"
      ? await Promise.all([
          loadBookingInvoices(supabase, org, e.id),
          invoicer ? loadInvoiceDrafts(supabase, org, e.id) : { drafts: [], failed: false },
        ])
      : [null, null];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        title={e.title}
        description={[t(`statuses.${e.status}`), location?.name].filter(Boolean).join(" · ")}
        actions={
          <div className="flex flex-wrap gap-2">
            {e.sheet_version > 0 ? (
              <Button asChild variant="secondary">
                <Link href={`${base}/${e.id}/sheet`}>{t("viewSheet")}</Link>
              </Button>
            ) : null}
            {writer && !manager && !closed ? (
              <Button asChild variant="secondary">
                <Link href={`${base}/${e.id}/sheet/edit`}>{t("sheet.editLink")}</Link>
              </Button>
            ) : null}
            {manager && !closed ? (
              <Button asChild variant="secondary">
                <Link href={`${base}/${e.id}/edit`}>{t("edit")}</Link>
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

      <LinkTabs
        label={e.title}
        tabs={tabs.map((x) => ({
          href: x.key === "overview" ? eventPage : `${eventPage}?tab=${x.key}`,
          label: x.label,
          active: x.key === tab,
        }))}
      />

      {tab === "overview" ? (
        <TintBox heading="h2" tone="peach" title={t("form.booking")}>
          <FactRows
            phoneFit
            className={FACT_UNDER}
            facts={[
              e.status === "cancelled" && e.cancelled_reason
                ? {
                    label: t("statuses.cancelled"),
                    value: t("cancelledBecause", { reason: e.cancelled_reason }),
                    alert: true,
                  }
                : null,
              ...facts.map(([label, value]) => (value ? { label, value } : null)),
              sheetWord ? { label: t("sheet.title"), value: sheetWord, alert: true } : null,
              late
                ? {
                    label: t("tasks.title"),
                    value: `${late} ${t("tasks.overdue").toLowerCase()}`,
                    alert: true,
                  }
                : null,
            ]}
          />
          {e.team_notes ? (
            <div className="border-border border-t px-5 py-3">
              <p>{t("form.teamNotes")}</p>
              <p className="font-semibold whitespace-pre-line">{e.team_notes}</p>
            </div>
          ) : null}
        </TintBox>
      ) : null}

      {manager && tab === "overview" ? (
        <TintBox
          heading="h2"
          tone="mauve"
          title={t("statusTitle")}
          count={t(`statuses.${e.status}`)}
          description={t(`statusHint.${e.status}`)}
        >
          <BoxBody>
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

                      variant={s === "confirmed" || s === "completed" ? "primary" : "secondary"}
                    >
                      {t(`moveTo.${s}`)}
                    </SubmitButton>
                  </ActionForm>
                ))}
            </div>
            {NEXT_STATUSES[e.status].includes("cancelled") ? (
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center underline underline-offset-4">
                  {t("cancel.title")}
                </summary>
                <ActionForm action={setEventStatus} className="mt-2 max-w-3xl">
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
                  <p className="text-muted-foreground text-sm">{t("cancel.hint")}</p>
                  <SubmitButton size="sm" variant="destructive" className="self-start">
                    {t("cancel.confirm")}
                  </SubmitButton>
                </ActionForm>
              </details>
            ) : null}
            {e.status === "provisional" ? (
              <ActionForm action={setHold}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="eventId" value={e.id} />
                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="hold-until">{t("hold.label")}</Label>
                    <Input
                      id="hold-until"
                      name="holdUntil"
                      type="date"
                      className="w-44"
                      defaultValue={e.hold_until ?? ""}
                      aria-describedby="hold-hint"
                    />
                  </div>
                  <SubmitButton size="sm" variant="secondary">
                    {t("hold.save")}
                  </SubmitButton>
                </div>
                <p id="hold-hint" className="text-muted-foreground text-sm">
                  {t("hold.hint")}
                </p>
              </ActionForm>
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
                  <SubmitButton size="sm" variant="secondary">
                    {t("saveFinalNumbers")}
                  </SubmitButton>
                </div>
              </ActionForm>
            ) : null}
          </BoxBody>
        </TintBox>
      ) : null}

      {manager && tab === "overview" ? (
        <TintBox
          heading="h2"
          tone="cream"
          title={t("form.organiser")}
          description={t("organiserPrivate")}
        >
          {visibleMoney.length ? (
            <FactRows
              phoneFit
              className={FACT_UNDER}
              facts={visibleMoney.map(([label, value]) => ({ label, value }))}
            />
          ) : (
            <p className="text-muted-foreground border-border border-t px-5 py-4">
              {t("noOrganiser")}
            </p>
          )}
          {d?.sales_notes ? (
            <div className="border-border border-t px-5 py-3">
              <p>{t("form.salesNotes")}</p>
              <p className="font-semibold whitespace-pre-line">{d.sales_notes}</p>
            </div>
          ) : null}
        </TintBox>
      ) : null}

      {tab === "sheet" ? (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("sheet.title")}
          description={
            e.sheet_version > 0
              ? t("sheet.issuedVersion", {
                  version: e.sheet_version,
                  date: formatDateTime(e.sheet_issued_at),
                })
              : t("sheet.notIssued")
          }
        >
          <BoxBody>
            {manager && e.sheet_changed_at && e.sheet_version > 0 ? (
              <Alert tone="warning">{t("sheet.changedSince")}</Alert>
            ) : null}
            {writer ? (
              <p>
                {sheetLoadFailed
                  ? t("sheet.loadError")
                  : t("sheet.draftCount", { count: draftCount })}{" "}
                {!closed ? (
                  <Link
                    className="font-semibold underline underline-offset-4"
                    href={`${base}/${e.id}/sheet/edit`}
                  >
                    {t("sheet.edit")}
                  </Link>
                ) : null}
              </p>
            ) : null}
            {manager && e.status === "confirmed" && draft.length > 0 ? (
              <ActionForm action={issueSheet} className="max-w-3xl">
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="eventId" value={e.id} />
                {e.sheet_version > 0 ? (
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="issue-note">{t("sheet.changeNote")}</Label>
                    <Input id="issue-note" name="note" required maxLength={500} />
                  </div>
                ) : null}
                <p className="text-muted-foreground text-sm">{t("sheet.issueHint")}</p>
                <SubmitButton size="sm" className="self-start">
                  {e.sheet_version > 0 ? t("sheet.issueNew") : t("sheet.issue")}
                </SubmitButton>
              </ActionForm>
            ) : manager && e.status !== "confirmed" && !closed ? (
              <p className="text-muted-foreground text-sm">{t("sheet.confirmFirst")}</p>
            ) : null}
          </BoxBody>
          {versions?.length ? (
            <ul className="divide-border border-border divide-y border-t">
              {versions.map((v) => (
                <li key={v.version}>
                  <ListRow
                    href={`${base}/${e.id}/sheet?v=${v.version}`}
                    fullTitle
                    title={t("sheet.versionN", { version: v.version })}
                    meta={[
                      formatDateTime(v.issued_at),
                      displayName(everyone, v.issued_by),
                      v.change_note,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  />
                </li>
              ))}
            </ul>
          ) : null}
        </TintBox>
      ) : null}

      {tab === "menu" && showMenu ? (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("menu.title")}
          description={t("menu.description")}
        >
          <BoxBody>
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
                uploaded_label: displayName(everyone, m.uploaded_by),
                withdrawn_at: m.withdrawn_at,
              }))}
              canAttach={canAttachMenu}
              canWithdrawAny={manager}
              closed={closed}
              failed={menuList.failed}
            />
          </BoxBody>
        </TintBox>
      ) : null}

      {tab === "menu" && writer && readers && readerOptions ? (
        <TintBox
          heading="h2"
          tone="mauve"
          title={t("readers.title")}
          description={t("readers.description")}
        >
          <BoxBody>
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
          </BoxBody>
        </TintBox>
      ) : null}

      {sent && drafts ? <NotPublicNote ws={ws} /> : null}
      {sent && drafts ? (
        <DocumentsTab
          base={`${eventPage}/documents`}
          documents={sent.documents}
          failed={sent.failed || drafts.failed}
          drafts={drafts}
          open={manager && !closed}
          toConfirm={
            manager &&
            (e.status === "enquiry" || e.status === "provisional") &&
            sent.documents.some((x) => x.kind === "contract" && x.state === "accepted")
          }
          deposit={
            d?.deposit_pence
              ? {
                  pence: d.deposit_pence,
                  dueOn: d.deposit_due_on,
                  paid: Boolean(d.deposit_paid_on),
                }
              : null
          }
          people={people}
        />
      ) : null}

      {billed && billDrafts ? (
        <InvoicesTab
          events={base}
          eventId={e.id}
          invoices={billed.invoices}
          drafts={billDrafts.drafts}
          failed={billed.failed || billDrafts.failed}
          full={invoicer}
        />
      ) : null}

      {tab === "tasks" ? (
        <ListRows
          tone="peach"
          title={t("tasks.title")}
          count={tasks.length}
          description={manager ? undefined : t("tasks.yours")}
        >
          {tasks.length ? null : <EmptyState title={t("tasks.none")} />}
          {tasks.map((task) => {
            const overdue = !task.done_at && task.due_on < today;
            const canTick = manager || task.assignee_id === me;
            return (
              <ActionRow
                phoneFit
                key={task.id}
                title={
                  <span
                    className={task.done_at ? "text-muted-foreground font-normal line-through" : ""}
                  >
                    {task.title}
                  </span>
                }
                meta={[
                  t("tasks.due", { date: formatDate(task.due_on) }),
                  task.assignee_id ? displayName(everyone, task.assignee_id) : t("tasks.nobody"),
                  task.done_at
                    ? t("tasks.doneBy", {
                        name: displayName(everyone, task.done_by) || "—",
                        date: formatDateTime(task.done_at),
                      })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                word={overdue ? t("tasks.overdue") : undefined}
                alert={overdue}
              >
                {canTick && e.status !== "cancelled" ? (
                  <ActionForm action={setTaskDone}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="taskId" value={task.id} />
                    <input type="hidden" name="done" value={task.done_at ? "0" : "1"} />
                    <SubmitButton
                      size="sm"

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
                    <SubmitButton size="sm" variant="ghost">
                      {t("tasks.delete")}
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </ActionRow>
            );
          })}
          {manager && !closed ? (
            <OpenRow title={t("tasks.newTitle")} open>
              <ActionForm action={saveTask} className="max-w-3xl">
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
                <SubmitButton size="sm" variant="secondary" className="self-start">
                  {t("tasks.add")}
                </SubmitButton>
              </ActionForm>
            </OpenRow>
          ) : null}
        </ListRows>
      ) : null}
    </div>
  );
}

/** The London date (YYYY-MM-DD) of a timestamp. */
function formatDateIso(iso: string): string {
  const [dd, mm, yyyy] = formatDate(iso).split("/");
  return `${yyyy}-${mm}-${dd}`;
}
