import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { PreviousNext } from "@/components/ui/previous-next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/link-tabs";
import { TintBox } from "@/components/ui/tint-box";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SeenField } from "@/components/forms/seen-field";
import { RowPanel } from "@/components/forms/row-panel";
import { SubmitButton } from "@/components/forms/submit-button";
import { listTeam } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { getCurrentProperty } from "@/core/properties";
import { addDays, formatDate, isoToLondonLocal, londonToday, nowMs } from "@/core/time";
import { formatPence } from "@/core/money";
import { createClient } from "@/lib/supabase/server";
import { parseWeek, weekBounds } from "@/modules/rota/week";
import { hm, missedClockOut, noShowActions, type Flag } from "@/modules/time/attendance";
import {
  addEntry,
  addTimeForShift,
  approveEntry,
  approveWeek,
  correctEntry,
  createTimesheetsFromRota,
  reopenEntry,
} from "@/modules/time/actions";
import { loadTimesheetWeek, recentLeavers } from "@/modules/time/data";
import { loadClockPhotos } from "@/modules/time/photo-data";
import { seenEntry } from "@/modules/time/seen-entry";
import { ClockPhotoStrip } from "@/modules/time/components/clock-photo-strip";
import { breakEdit } from "@/modules/time/break-edit";
import { BreakStepper } from "@/modules/time/components/break-stepper";
import { recordNoShow } from "@/modules/rota/absence-actions";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("time.sheets");
  return { title: t("title") };
}

const local = (iso: string) => isoToLondonLocal(iso);
const hhmm = (iso: string) => local(iso).slice(11, 16);

/** Clocked time against the rota for one week at the current property. */
export default async function TimesheetsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/rota/timesheets">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "time_attendance");
  if (!can(ws, "time.manage")) notFound();
  const t = await getTranslations("time.sheets");
  const tf = await getTranslations("time.flags");
  const tr = await getTranslations("rota");
  const tb = await getTranslations("time.sheets.breakEdit");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/rota/timesheets`;
  const today = londonToday();
  const monday = parseWeek(sp.week, today);
  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <Alert tone="info">{tr("noProperty")}</Alert>
      </div>
    );
  }
  // Rota against clocked cost needs pay access and two-step sign-in (checked again in the database).
  const showCost = ws.enabledModules.has("hr_pay") && can(ws, "pay.manage") && twoStepOk(ws);
  const supabase = await createClient();
  const costArgs = {
    p_org: ws.organisation.id,
    p_location: current.id,
    p_from: monday,
    p_to: addDays(monday, 6),
  };
  const week = weekBounds(monday);
  // Taking back an approval needs pay access; the database asks for two-step sign-in as well.
  const mayReopen = can(ws, "pay.manage");
  const canReopen = mayReopen && twoStepOk(ws);
  const [data, rotaCost, clockedCost, fromRota, bandsRes, photos, exportsRes, team, leavers] =
    await Promise.all([
      loadTimesheetWeek(ws, current.id, monday),
      showCost ? supabase.rpc("labour_cost", costArgs) : null,
      showCost ? supabase.rpc("labour_cost_actual", costArgs) : null,
      // Finished published shifts and whether a timesheet would be created (preview only).
      supabase.rpc("rota_timesheet_candidates", { p_location: current.id, p_week: monday }),
      // Under-18 bands, for the break warning (rota managers only; never a date of birth).
      can(ws, "rota.manage")
        ? supabase.rpc("rota_young_workers", {
            p_org: ws.organisation.id,
            p_from: monday,
            p_to: addDays(monday, 6),
          })
        : Promise.resolve({
            data: [] as { membership_id: string; from_date: string; to_date: string }[],
            error: null,
          }),
      // Tablet photos (or "No photo") for each clock event.
      loadClockPhotos(ws.organisation.id, current.id, week.startIso, week.endIso),
      // Approved time that is already in a payroll download, to say so before it is reopened.
      canReopen
        ? supabase.rpc("timesheet_exports", {
            p_location: current.id,
            p_from: monday,
            p_to: addDays(monday, 6),
          })
        : null,
      listTeam(ws),
      recentLeavers(ws, current.id),
    ]);
  const exportedAt = new Map((exportsRes?.data ?? []).map((x) => [x.entry_id, x.exported_at]));
  const youngOn = (membershipId: string, day: string) =>
    (bandsRes.data ?? []).some(
      (b) => b.membership_id === membershipId && b.from_date <= day && day <= b.to_date,
    );
  // Refused (not theirs to run, or the rota is off) is not a failure: as before, nothing is shown.
  const didFail = (error: { code: string } | null) => Boolean(error && error.code !== "42501");
  const fromRotaFailed = didFail(fromRota.error);
  const candidates = fromRota.error ? [] : (fromRota.data ?? []);
  const toCreate = candidates.filter((c) => c.state === "create");
  // Offered for a missing clock-in: only what the database will accept from this person.
  const mayRecordAbsence = ws.enabledModules.has("rota") && can(ws, "rota.manage");
  const forNoShow = {
    me: ws.membershipId,
    canAdd: new Set(toCreate.map((c) => c.shift_id)),
    canRecordFor: new Set(
      mayRecordAbsence ? team.filter((m) => m.inReach).map((m) => m.membershipId) : [],
    ),
  };
  const alreadyDone = candidates.length - toCreate.length;
  const costFailed = didFail(rotaCost?.error ?? null) || didFail(clockedCost?.error ?? null);
  const costDays =
    rotaCost && clockedCost && !rotaCost.error && !clockedCost.error
      ? Array.from({ length: 7 }, (_, i) => {
          const day = addDays(monday, i);
          const r = (rotaCost.data ?? []).find((x) => x.work_date === day);
          const c = (clockedCost.data ?? []).find((x) => x.work_date === day);
          return {
            day,
            rota: r?.cost_pence ?? 0,
            clocked: c?.cost_pence ?? 0,
            uncosted: (r?.uncosted_shifts ?? 0) + (c?.uncosted_entries ?? 0),
          };
        })
      : null;
  const nowIso = new Date(nowMs()).toISOString();
  const signed = (m: number) => `${m > 0 ? "+" : m < 0 ? "−" : "±"}${Math.abs(m)}`;
  const dur = (minutes: number) => t("duration", hm(minutes));
  const flagText = (f: Flag) =>
    f.kind === "outside"
      ? f.metres === null
        ? tf("outsideUnknown")
        : tf("outside", {
            distance: f.metres >= 1000 ? `${(f.metres / 1000).toFixed(1)} km` : `${f.metres} m`,
          })
      : "minutes" in f
        ? tf(f.kind, { minutes: f.minutes })
        : tf(f.kind);
  const red = (f: Flag) =>
    f.kind === "outside" || f.kind === "missed_break" || f.kind === "not_clocked_out";
  const view = showCost && sp.view === "cost" ? "cost" : "time";
  const adding = view === "time" && sp.new === "time";
  const weekHref = (over: Record<string, string> = {}, w = monday) =>
    `${base}?${new URLSearchParams({ week: w, ...over }).toString()}`;
  const keepView = view === "cost" ? { view } : undefined;
  const entries = data.people.reduce((n, p) => n + p.rows.length, 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Button asChild variant="secondary">
              <Link href={`/app/${slug}/rota/clocking`}>{t("setup")}</Link>
            </Button>
            <Button asChild variant="secondary">
              <a href={`${base}/export?week=${monday}`} download>
                {t("csv")}
              </a>
            </Button>
            {adding ? null : (
              <Button asChild variant="secondary">
                <Link href={`${weekHref({ new: "time" })}#add-time`}>{t("add.title")}</Link>
              </Button>
            )}
            {data.failed.time ? null : (
              <ActionForm action={approveWeek}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="locationId" value={current.id} />
                <input type="hidden" name="week" value={monday} />
                <SubmitButton size="md" disabled={data.waiting === 0}>
                  {data.waiting ? t("approveAll", { count: data.waiting }) : t("allApproved")}
                </SubmitButton>
              </ActionForm>
            )}
          </>
        }
      />

      {showCost ? (
        <LinkTabs
          label={t("tabsLabel")}
          tabs={[
            { href: weekHref(), label: t("title"), active: view === "time" },
            { href: weekHref({ view: "cost" }), label: t("cost.title"), active: view === "cost" },
          ]}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-2 font-semibold">
          {tr("weekOf", { start: formatDate(monday), end: formatDate(addDays(monday, 6)) })}
        </p>
        <PreviousNext
          previous={{ href: weekHref(keepView, addDays(monday, -7)), label: tr("previousWeek") }}
          next={{ href: weekHref(keepView, addDays(monday, 7)), label: tr("nextWeek") }}
        />
      </div>

      {data.failed.any ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}

      {didFail(bandsRes.error) ? <Alert tone="danger">{t("youngLoadFailed")}</Alert> : null}

      {photos ? null : <Alert tone="warning">{t("photosLoadFailed")}</Alert>}

      {exportsRes?.error ? <Alert tone="warning">{t("reopenExportsFailed")}</Alert> : null}

      {costFailed ? <Alert tone="danger">{t("cost.loadFailed")}</Alert> : null}

      {adding ? (
        <TintBox
          id="add-time"
          heading="h2"
          title={t("add.title")}
          description={t("add.hint")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <div className="border-border border-t px-5 pt-4 pb-5">
            <ActionForm action={addEntry} className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="locationId" value={current.id} />
              <div className="flex flex-col gap-1 sm:col-span-2">
                <Label htmlFor="add-person">{t("add.person")}</Label>
                <Select id="add-person" name="membershipId" required defaultValue="">
                  <option value="" disabled>
                    {t("add.choose")}
                  </option>
                  {data.team
                    .filter((m) => m.membershipId !== ws.membershipId)
                    .map((m) => (
                      <option key={m.membershipId} value={m.membershipId}>
                        {m.name}
                      </option>
                    ))}
                  {leavers.map((m) => (
                    <option key={m.membershipId} value={m.membershipId}>
                      {t("add.left", { name: m.name, date: formatDate(m.lastDay) })}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="add-in">{t("clockIn")}</Label>
                <Input id="add-in" name="clockIn" type="datetime-local" required />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="add-out">{t("clockOut")}</Label>
                <Input id="add-out" name="clockOut" type="datetime-local" required />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="add-break">{t("breakMinutes")}</Label>
                <Input
                  id="add-break"
                  name="breakMinutes"
                  type="number"
                  min={0}
                  max={600}
                  defaultValue={30}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="add-note">{t("note")}</Label>
                <Input id="add-note" name="note" maxLength={300} placeholder={t("add.noteHint")} />
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <SubmitButton>{t("add.submit")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={weekHref()}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </div>
        </TintBox>
      ) : null}

      {view === "cost" && costDays ? (
        <TintBox heading="h2" title={t("cost.title")} description={t("cost.hint")} tone="mauve">
          <div className="border-border border-t px-5 py-4">
            <TableScroll>
              <Table className="min-w-[520px]">
                <TableHeader>
                  <tr>
                    <TableHead>{t("cost.day")}</TableHead>
                    <TableHead className="text-right">{t("cost.rota")}</TableHead>
                    <TableHead className="text-right">{t("cost.clocked")}</TableHead>
                    <TableHead className="text-right">{t("cost.difference")}</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {costDays.map((c) => (
                    <TableRow key={c.day}>
                      <TableCell>{formatDate(c.day).slice(0, 5)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatPence(c.rota)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatPence(c.clocked)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {c.clocked - c.rota === 0
                          ? "—"
                          : `${c.clocked > c.rota ? "+" : "−"}${formatPence(Math.abs(c.clocked - c.rota))}`}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="font-semibold">
                    <TableCell>{t("cost.total")}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatPence(costDays.reduce((a, c) => a + c.rota, 0))}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatPence(costDays.reduce((a, c) => a + c.clocked, 0))}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                </TableBody>
              </Table>
              {costDays.some((c) => c.uncosted) ? (
                <p className="text-muted-foreground mt-2 text-sm">{t("cost.uncosted")}</p>
              ) : null}
            </TableScroll>
          </div>
        </TintBox>
      ) : null}

      {view === "time" && data.noShows.length ? (
        <TintBox
          heading="h2"
          title={t("noShowsTitle", { count: data.noShows.length })}
          description={t("noShowsHint")}
          tone="cream"
        >
          <ul className="border-border divide-border divide-y border-t">
            {data.noShows.map((s) => {
              const offer = noShowActions(s, { ...forNoShow, nowIso });
              return (
                <li key={s.id} className="px-5 py-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 basis-60 font-semibold">
                      {data.names.get(s.membershipId ?? "") ?? tr("someone")} ·{" "}
                      {formatDate(local(s.startsAt).slice(0, 10))} {hhmm(s.startsAt)}–
                      {hhmm(s.endsAt)}
                    </span>
                    {offer.worked ? (
                      <ActionForm action={addTimeForShift}>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="shiftId" value={s.id} />
                        <SubmitButton variant="secondary">{t("workedIt")}</SubmitButton>
                      </ActionForm>
                    ) : null}
                    {offer.absence && s.membershipId ? (
                      <>
                        <ActionForm action={recordNoShow}>
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="membershipId" value={s.membershipId} />
                          <input type="hidden" name="date" value={local(s.startsAt).slice(0, 10)} />
                          <SubmitButton
                            size="md"
                            variant="secondary"
                            aria-label={t("recordNoShowFor", {
                              name: data.names.get(s.membershipId) ?? tr("someone"),
                              date: formatDate(local(s.startsAt).slice(0, 10)),
                            })}
                          >
                            {t("recordNoShow")}
                          </SubmitButton>
                        </ActionForm>
                        <Link
                          href={`/app/${slug}/rota/leave`}
                          className="text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline"
                        >
                          {t("recordAbsence")}
                        </Link>
                      </>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </TintBox>
      ) : null}

      {view === "cost" || data.failed.time ? null : data.people.length === 0 ? (
        data.failed.shifts ? null : (
          <EmptyState title={t("empty")} />
        )
      ) : (
        <TintBox heading="h2" title={t("clockedTime")} count={entries} tone="peach">
          {/* Never "Show more" here: "Approve all" is above, so every entry must be on screen. */}
          <ul className="border-border divide-border divide-y border-t">
            {data.people.flatMap((p) => [
              <li
                key={p.membershipId}
                className="flex flex-wrap items-baseline justify-between gap-x-4 px-5 pt-4 pb-2"
              >
                <h3 className="font-bold">{p.name || tr("someone")}</h3>
                <span className="text-muted-foreground tabular-nums">
                  {p.rows.length === 0 ? `${t("noTime")} ` : ""}
                  {data.failed.shifts
                    ? t("totalsNoRota", { paid: dur(p.paid) })
                    : t("totals", { paid: dur(p.paid), scheduled: dur(p.scheduled) })}
                </span>
              </li>,
              ...p.rows.map((r) => {
                const e = r.entry;
                const day = local(e.clockInAt).slice(0, 10);
                const mine = e.membershipId === ws.membershipId;
                const young = youngOn(e.membershipId, day);
                const spanMinutes = e.clockOutAt
                  ? Math.round((Date.parse(e.clockOutAt) - Date.parse(e.clockInAt)) / 60000)
                  : null;
                // "Correct" holds the break buttons, so their warning is also said here.
                const noBreak =
                  e.status === "completed" &&
                  spanMinutes !== null &&
                  breakEdit({
                    current: r.breakMinutes,
                    next: r.breakMinutes,
                    spanMinutes,
                    young,
                  }).noBreakWarning;
                const missed = missedClockOut(e, nowIso);
                const who = `${p.name || tr("someone")} ${formatDate(day)}`;
                const status = missed
                  ? t("noClockOut")
                  : e.autoApproved
                    ? t("autoApproved")
                    : t(`status.${e.status}`);
                const quiet = [
                  r.variance !== null ? t("variance", { value: signed(r.variance) }) : null,
                  t(`method.${e.method}`),
                  e.noClockOut && e.clockOutAt ? t("finishAdded") : null,
                  e.inDistanceM !== null && !e.inOutside ? t("near", { m: e.inDistanceM }) : null,
                  e.originalClockInAt || e.originalClockOutAt
                    ? t("edited", {
                        was: `${e.originalClockInAt ? hhmm(e.originalClockInAt) : ""}–${e.originalClockOutAt ? hhmm(e.originalClockOutAt) : ""}`,
                      })
                    : null,
                ].filter(Boolean);
                return (
                  <li
                    key={e.id}
                    data-entry={e.id}
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 px-5 py-2"
                  >
                    <div className="min-w-0 flex-1 basis-72">
                      <p className="flex flex-wrap items-baseline gap-x-5 tabular-nums">
                        <span className="w-12 font-bold">{formatDate(day).slice(0, 5)}</span>
                        <span className="md:w-36">
                          <span className="text-muted-foreground text-sm">{t("rota")} </span>
                          {r.shift
                            ? `${hhmm(r.shift.startsAt)}–${hhmm(r.shift.endsAt)}`
                            : data.failed.shifts
                              ? t("rotaNotLoaded")
                              : "—"}
                        </span>
                        <span className="font-semibold md:w-44">
                          <span className="text-muted-foreground text-sm font-normal">
                            {t("actual")}{" "}
                          </span>
                          {hhmm(e.clockInAt)}–
                          {e.clockOutAt ? hhmm(e.clockOutAt) : missed ? "" : t("stillIn")}
                        </span>
                        <span>
                          {t("breakPaid", { brk: r.breakMinutes, paid: dur(r.paidMinutes) })}
                        </span>
                      </p>
                      <p className="text-muted-foreground text-sm">
                        {noBreak ? (
                          <span className="font-bold text-(--danger-text)">
                            {young ? tb("warnYoung") : tb("warn")}
                            {" · "}
                          </span>
                        ) : null}
                        {r.flags.map((f, i) => (
                          <span
                            key={i}
                            className={red(f) ? "font-bold text-(--danger-text)" : "font-bold"}
                          >
                            {flagText(f)}
                            {" · "}
                          </span>
                        ))}
                        {quiet.join(" · ")}
                      </p>
                      {e.managerNote ? <p className="text-sm">{e.managerNote}</p> : null}
                      {r.reopened.map((x) => {
                        const said = {
                          date: formatDate(x.at),
                          reason: x.reason,
                          was: `${hhmm(x.clockInAt)}–${hhmm(x.clockOutAt)}`,
                          brk: x.breakMinutes,
                        };
                        return (
                          <p key={x.at} className="text-muted-foreground text-sm">
                            {x.exportedAt
                              ? t("reopenedExported", {
                                  ...said,
                                  exported: formatDate(x.exportedAt),
                                })
                              : t("reopened", said)}
                          </p>
                        );
                      })}
                      {photos?.get(e.id) ? (
                        <ClockPhotoStrip photos={photos.get(e.id) ?? []} name={p.name} />
                      ) : null}
                      {e.status === "completed" && mine ? (
                        <p className="text-muted-foreground text-sm">{t("ownEntry")}</p>
                      ) : null}
                    </div>
                    <span className="font-bold">{status}</span>
                    {(e.status === "completed" || missed) && !mine ? (
                      <>
                        {missed ? null : (
                          <ActionForm action={approveEntry}>
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="entryId" value={e.id} />
                            <input type="hidden" name="seen" value={seenEntry(e)} />
                            <SubmitButton size="md" variant="secondary">
                              <span>
                                {t("approve")}
                                <span className="sr-only">, {who}</span>
                              </span>
                            </SubmitButton>
                          </ActionForm>
                        )}
                        <RowPanel
                          id={`correct-${e.id}`}
                          label={missed ? t("addFinish") : t("correct")}
                          name={who}
                        >
                          {/* Starts again when the entry changed: after a save here, both forms show it. */}
                          <div key={seenEntry(e)} className="flex flex-col gap-5 pt-2 pb-3">
                            {missed ? <p className="text-sm">{t("addFinishHint")}</p> : null}
                            {spanMinutes !== null ? (
                              <BreakStepper
                                orgSlug={slug}
                                entryId={e.id}
                                seen={seenEntry(e)}
                                current={r.breakMinutes}
                                plannedBreak={r.shift?.breakMinutes ?? null}
                                spanMinutes={spanMinutes}
                                young={young}
                              />
                            ) : null}
                            <ActionForm
                              action={correctEntry}
                              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
                            >
                              <input type="hidden" name="orgSlug" value={slug} />
                              <input type="hidden" name="entryId" value={e.id} />
                              <SeenField value={seenEntry(e)} />
                              <div className="flex flex-col gap-1">
                                <Label htmlFor={`in-${e.id}`}>{t("clockIn")}</Label>
                                <Input
                                  id={`in-${e.id}`}
                                  name="clockIn"
                                  type="datetime-local"
                                  required
                                  defaultValue={local(e.clockInAt)}
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <Label htmlFor={`out-${e.id}`}>{t("clockOut")}</Label>
                                <Input
                                  id={`out-${e.id}`}
                                  name="clockOut"
                                  type="datetime-local"
                                  required
                                  defaultValue={e.clockOutAt ? local(e.clockOutAt) : ""}
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <Label htmlFor={`brk-${e.id}`}>{t("breakMinutes")}</Label>
                                <Input
                                  id={`brk-${e.id}`}
                                  name="breakMinutes"
                                  type="number"
                                  min={0}
                                  max={600}
                                  // (Left empty when nothing is known: the break may not have ended.)
                                  defaultValue={missed ? r.breakMinutes || "" : r.breakMinutes}
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <Label htmlFor={`note-${e.id}`}>{t("note")}</Label>
                                <Input
                                  id={`note-${e.id}`}
                                  name="note"
                                  maxLength={300}
                                  defaultValue={e.managerNote ?? ""}
                                />
                              </div>
                              <SubmitButton variant="secondary" className="sm:justify-self-start">
                                {missed ? t("saveFinish") : t("saveCorrection")}
                              </SubmitButton>
                            </ActionForm>
                          </div>
                        </RowPanel>
                      </>
                    ) : null}
                    {e.status === "approved" && !mine && mayReopen ? (
                      <RowPanel id={`reopen-${e.id}`} label={t("reopen")} name={who}>
                        {canReopen ? (
                          <ActionForm
                            action={reopenEntry}
                            className="flex flex-col gap-3 pt-2 pb-3"
                          >
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="entryId" value={e.id} />
                            <p className="text-sm">{t("reopenHint")}</p>
                            {exportedAt.has(e.id) ? (
                              <Alert tone="warning" live={false}>
                                {t("reopenExported", { date: formatDate(exportedAt.get(e.id)) })}
                              </Alert>
                            ) : null}
                            <div className="flex flex-col gap-1">
                              <Label htmlFor={`reason-${e.id}`}>{t("reopenReason")}</Label>
                              <Input
                                id={`reason-${e.id}`}
                                name="reason"
                                required
                                minLength={3}
                                maxLength={300}
                                placeholder={t("reopenPlaceholder")}
                              />
                            </div>
                            <SubmitButton variant="secondary" className="self-start">
                              {t("reopenSubmit")}
                            </SubmitButton>
                          </ActionForm>
                        ) : (
                          <p className="pt-2 pb-3 text-sm">
                            {t("reopenTwoStep")}{" "}
                            <Link
                              href={`/verify?next=${encodeURIComponent(weekHref())}`}
                              className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
                            >
                              {t("reopenTwoStepLink")}
                            </Link>
                          </p>
                        )}
                      </RowPanel>
                    ) : null}
                  </li>
                );
              }),
            ])}
          </ul>
        </TintBox>
      )}

      {view === "time" && (fromRotaFailed || candidates.length) ? (
        <TintBox
          id="from-rota"
          heading="h2"
          title={t("fromRota.title")}
          description={t("fromRota.hint")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <div className="border-border flex flex-col gap-3 border-t px-5 py-4">
            {alreadyDone ? (
              <p className="text-muted-foreground text-sm">
                {t("fromRota.skipped", { count: alreadyDone })}
              </p>
            ) : null}
            {fromRotaFailed ? (
              <Alert tone="danger">{t("fromRota.loadFailed")}</Alert>
            ) : toCreate.length ? (
              <ActionForm action={createTimesheetsFromRota} className="flex flex-col gap-3">
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="locationId" value={current.id} />
                <input type="hidden" name="week" value={monday} />
                <fieldset className="flex flex-col gap-1">
                  <legend className="mb-1 font-semibold">
                    {t("fromRota.choose", { count: toCreate.length })}
                  </legend>
                  {toCreate.map((c) => (
                    <label key={c.shift_id} className="flex min-h-11 items-center gap-3">
                      <input
                        type="checkbox"
                        name="shiftId"
                        value={c.shift_id}
                        defaultChecked
                        className="accent-primary size-5 shrink-0"
                      />
                      <span>
                        {data.names.get(c.membership_id) ?? tr("someone")} ·{" "}
                        {formatDate(local(c.starts_at).slice(0, 10))} {hhmm(c.starts_at)}–
                        {hhmm(c.ends_at)}
                        {c.break_minutes ? ` · ${t("fromRota.break", { n: c.break_minutes })}` : ""}
                      </span>
                    </label>
                  ))}
                </fieldset>
                <SubmitButton
                  variant="secondary"
                  // The words are long for a phone: two lines rather than off the side.
                  className="h-auto min-h-12 self-start py-2 whitespace-normal"
                >
                  {t("fromRota.create")}
                </SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-sm">{t("fromRota.none")}</p>
            )}
          </div>
        </TintBox>
      ) : null}

      <p className="text-muted-foreground text-sm">{t("disclaimer")}</p>
    </div>
  );
}
