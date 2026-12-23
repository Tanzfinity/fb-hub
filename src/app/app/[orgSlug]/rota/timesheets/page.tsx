import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  CalendarDays,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  Settings2,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import {
  addDays,
  formatDate,
  formatLongDate,
  isoToLondonLocal,
  londonToday,
  nowMs,
} from "@/core/time";
import { formatPence } from "@/core/money";
import { createClient } from "@/lib/supabase/server";
import { parseWeek, weekBounds } from "@/modules/rota/week";
import { hm, type Flag } from "@/modules/time/attendance";
import {
  addEntry,
  addTimeForShift,
  approveEntry,
  approveWeek,
  correctEntry,
  createTimesheetsFromRota,
} from "@/modules/time/actions";
import { loadTimesheetWeek } from "@/modules/time/data";
import { loadClockPhotos } from "@/modules/time/photo-data";
import { ClockPhotoStrip } from "@/modules/time/components/clock-photo-strip";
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
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/rota/timesheets`;
  const today = londonToday();
  const monday = parseWeek(sp.week, today);
  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
        <Alert tone="info">{tr("noProperty")}</Alert>
      </div>
    );
  }
  // Rota against clocked cost needs pay access and two-step sign-in (checked again in the database).
  const showCost =
    ws.enabledModules.has("hr_pay") && can(ws, "pay.manage") && ws.user.aal === "aal2";
  const supabase = await createClient();
  const costArgs = {
    p_org: ws.organisation.id,
    p_location: current.id,
    p_from: monday,
    p_to: addDays(monday, 6),
  };
  const week = weekBounds(monday);
  const [data, rotaCost, clockedCost, fromRota, bandsRes, photos] = await Promise.all([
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
  ]);
  const youngOn = (membershipId: string, day: string) =>
    (bandsRes.data ?? []).some(
      (b) => b.membership_id === membershipId && b.from_date <= day && day <= b.to_date,
    );
  // Refused (not theirs to run, or the rota is off) is not a failure: as before, nothing is shown.
  const didFail = (error: { code: string } | null) => Boolean(error && error.code !== "42501");
  const fromRotaFailed = didFail(fromRota.error);
  const candidates = fromRota.error ? [] : (fromRota.data ?? []);
  const toCreate = candidates.filter((c) => c.state === "create");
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
  const tone = (f: Flag) =>
    f.kind === "outside" || f.kind === "missed_break" || f.kind === "not_clocked_out"
      ? "danger"
      : "warning";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
        actions={
          <Button asChild variant="secondary">
            <Link href={`/app/${slug}/rota/clocking`}>
              <Settings2 aria-hidden />
              {t("setup")}
            </Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="secondary" size="sm">
          <Link href={`${base}?week=${addDays(monday, -7)}`} aria-label={tr("previousWeek")}>
            <ChevronLeft aria-hidden />
          </Link>
        </Button>
        <p className="flex items-center gap-2 font-semibold">
          <CalendarDays className="size-4" aria-hidden />
          {tr("weekOf", { start: formatDate(monday), end: formatDate(addDays(monday, 6)) })}
        </p>
        <Button asChild variant="secondary" size="sm">
          <Link href={`${base}?week=${addDays(monday, 7)}`} aria-label={tr("nextWeek")}>
            <ChevronRight aria-hidden />
          </Link>
        </Button>
        <span className="flex flex-wrap gap-2 sm:ml-auto">
          <Button asChild variant="secondary" size="sm">
            <a href={`${base}/export?week=${monday}`} download>
              <Download aria-hidden />
              {t("csv")}
            </a>
          </Button>
          {data.failed.time ? null : (
            <ActionForm action={approveWeek}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="locationId" value={current.id} />
              <input type="hidden" name="week" value={monday} />
              <SubmitButton size="sm" disabled={data.waiting === 0}>
                <CheckCheck aria-hidden />
                {data.waiting ? t("approveAll", { count: data.waiting }) : t("allApproved")}
              </SubmitButton>
            </ActionForm>
          )}
        </span>
      </div>

      {data.failed.any ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}

      {didFail(bandsRes.error) ? <Alert tone="danger">{t("youngLoadFailed")}</Alert> : null}

      {data.noShows.length ? (
        <Alert tone="warning" title={t("noShowsTitle", { count: data.noShows.length })}>
          <p className="text-sm">{t("noShowsHint")}</p>
          <ul className="mt-1 list-disc pl-5">
            {data.noShows.map((s) => (
              <li key={s.id} className="py-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span>
                    {data.names.get(s.membershipId ?? "") ?? tr("someone")} ·{" "}
                    {formatDate(local(s.startsAt).slice(0, 10))} {hhmm(s.startsAt)}–{hhmm(s.endsAt)}
                  </span>
                  {s.endsAt < nowIso && s.membershipId !== ws.membershipId ? (
                    <ActionForm action={addTimeForShift}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="shiftId" value={s.id} />
                      <SubmitButton size="sm" variant="secondary">
                        {t("workedIt")}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                  {ws.enabledModules.has("rota") &&
                  can(ws, "rota.manage") &&
                  s.membershipId &&
                  s.membershipId !== ws.membershipId ? (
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
                        className="text-primary inline-flex min-h-11 items-center text-sm font-semibold hover:underline"
                      >
                        {t("recordAbsence")}
                      </Link>
                    </>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {photos ? null : <Alert tone="warning">{t("photosLoadFailed")}</Alert>}

      {costFailed ? <Alert tone="danger">{t("cost.loadFailed")}</Alert> : null}

      {costDays ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t("cost.title")}</CardTitle>
            <CardDescription>{t("cost.hint")}</CardDescription>
          </CardHeader>
          <CardContent>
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
                <p className="text-muted-foreground mt-2 text-xs">{t("cost.uncosted")}</p>
              ) : null}
            </TableScroll>
          </CardContent>
        </Card>
      ) : null}

      {data.failed.time ? null : data.people.length === 0 ? (
        data.failed.shifts ? null : (
          <p className="text-muted-foreground text-sm">{t("empty")}</p>
        )
      ) : (
        data.people.map((p) => (
          <Card key={p.membershipId}>
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-baseline justify-between gap-2 text-base">
                <span>{p.name || tr("someone")}</span>
                <span className="text-muted-foreground text-sm font-normal">
                  {data.failed.shifts
                    ? t("totalsNoRota", { paid: dur(p.paid) })
                    : t("totals", { paid: dur(p.paid), scheduled: dur(p.scheduled) })}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {p.rows.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("noTime")}</p>
              ) : (
                <ul className="divide-border flex flex-col divide-y">
                  {p.rows.map((r) => {
                    const e = r.entry;
                    const day = local(e.clockInAt).slice(0, 10);
                    return (
                      <li key={e.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                          <span className="w-24 font-semibold">{formatDate(day).slice(0, 5)}</span>
                          <span className="tabular-nums">
                            <span className="text-muted-foreground text-xs">{t("rota")} </span>
                            {r.shift
                              ? `${hhmm(r.shift.startsAt)}–${hhmm(r.shift.endsAt)}`
                              : data.failed.shifts
                                ? t("rotaNotLoaded")
                                : "—"}
                          </span>
                          <span className="font-semibold tabular-nums">
                            <span className="text-muted-foreground text-xs font-normal">
                              {t("actual")}{" "}
                            </span>
                            {hhmm(e.clockInAt)}–{e.clockOutAt ? hhmm(e.clockOutAt) : t("stillIn")}
                          </span>
                          <span className="text-sm">
                            {t("breakPaid", { brk: r.breakMinutes, paid: dur(r.paidMinutes) })}
                          </span>
                          {r.variance !== null ? (
                            <Badge tone={Math.abs(r.variance) > 30 ? "warning" : "neutral"}>
                              {t("variance", { value: signed(r.variance) })}
                            </Badge>
                          ) : null}
                          <Badge
                            tone={
                              e.status === "approved"
                                ? "success"
                                : e.status === "open"
                                  ? "info"
                                  : "neutral"
                            }
                            className="ml-auto"
                          >
                            {e.autoApproved ? t("autoApproved") : t(`status.${e.status}`)}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.flags.map((f, i) => (
                            <Badge key={i} tone={tone(f)}>
                              {flagText(f)}
                            </Badge>
                          ))}
                          <span className="text-muted-foreground text-xs">
                            {t(`method.${e.method}`)}
                            {e.inDistanceM !== null && !e.inOutside
                              ? ` · ${t("near", { m: e.inDistanceM })}`
                              : ""}
                            {e.originalClockInAt || e.originalClockOutAt
                              ? ` · ${t("edited", {
                                  was: `${e.originalClockInAt ? hhmm(e.originalClockInAt) : ""}–${e.originalClockOutAt ? hhmm(e.originalClockOutAt) : ""}`,
                                })}`
                              : ""}
                          </span>
                        </div>
                        {photos?.get(e.id) ? (
                          <ClockPhotoStrip photos={photos.get(e.id) ?? []} name={p.name} />
                        ) : null}
                        {e.managerNote ? <p className="text-sm">{e.managerNote}</p> : null}
                        {e.status === "completed" &&
                        e.clockOutAt &&
                        e.membershipId !== ws.membershipId ? (
                          <BreakStepper
                            orgSlug={slug}
                            entryId={e.id}
                            current={r.breakMinutes}
                            plannedBreak={r.shift?.breakMinutes ?? null}
                            spanMinutes={Math.round(
                              (Date.parse(e.clockOutAt) - Date.parse(e.clockInAt)) / 60000,
                            )}
                            young={youngOn(e.membershipId, day)}
                          />
                        ) : null}
                        {e.status === "completed" ? (
                          <div className="flex flex-wrap items-start gap-3">
                            {e.membershipId !== ws.membershipId ? (
                              <ActionForm action={approveEntry}>
                                <input type="hidden" name="orgSlug" value={slug} />
                                <input type="hidden" name="entryId" value={e.id} />
                                <SubmitButton size="sm" variant="secondary">
                                  {t("approve")}
                                </SubmitButton>
                              </ActionForm>
                            ) : (
                              <span className="text-muted-foreground text-xs">{t("ownEntry")}</span>
                            )}
                            {e.membershipId !== ws.membershipId ? (
                              <details className="flex-1">
                                <summary className="text-primary flex h-9 cursor-pointer items-center text-sm font-semibold">
                                  {t("correct")}
                                </summary>
                                <ActionForm
                                  action={correctEntry}
                                  className="mt-2 grid gap-3 sm:grid-cols-2"
                                >
                                  <input type="hidden" name="orgSlug" value={slug} />
                                  <input type="hidden" name="entryId" value={e.id} />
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
                                      defaultValue={r.breakMinutes}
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
                                  <SubmitButton size="sm" className="sm:justify-self-start">
                                    {t("saveCorrection")}
                                  </SubmitButton>
                                </ActionForm>
                              </details>
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        ))
      )}

      {fromRotaFailed || candidates.length ? (
        <Card id="from-rota">
          <CardHeader>
            <CardTitle>{t("fromRota.title")}</CardTitle>
            <CardDescription>{t("fromRota.hint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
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
                  <legend className="mb-1 text-sm font-semibold">
                    {t("fromRota.choose", { count: toCreate.length })}
                  </legend>
                  {toCreate.map((c) => (
                    <label key={c.shift_id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        name="shiftId"
                        value={c.shift_id}
                        defaultChecked
                        className="accent-primary size-4"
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
                <SubmitButton size="md" className="self-start">
                  {t("fromRota.create")}
                </SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-sm">{t("fromRota.none")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("add.title")}</CardTitle>
          <CardDescription>{t("add.hint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={addEntry} className="grid gap-3 sm:grid-cols-2">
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
            <SubmitButton size="sm" className="sm:justify-self-start">
              {t("add.submit")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
