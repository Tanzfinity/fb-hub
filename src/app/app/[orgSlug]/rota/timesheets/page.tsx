import type { Metadata } from "next";
import Link from "next/link";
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
import { addDays, formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { parseWeek } from "@/modules/rota/week";
import { hm, type Flag } from "@/modules/time/attendance";
import { addEntry, approveEntry, approveWeek, correctEntry } from "@/modules/time/actions";
import { loadTimesheetWeek } from "@/modules/time/data";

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
        <PageHeader eyebrow={ws.organisation.name} title={t("title")} />
        <Alert tone="info">{tr("noProperty")}</Alert>
      </div>
    );
  }
  const data = await loadTimesheetWeek(ws, current.id, monday);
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
        eyebrow={`${ws.organisation.name} · ${current.name}`}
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
          <ActionForm action={approveWeek}>
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="locationId" value={current.id} />
            <input type="hidden" name="week" value={monday} />
            <SubmitButton size="sm" disabled={data.waiting === 0}>
              <CheckCheck aria-hidden />
              {data.waiting ? t("approveAll", { count: data.waiting }) : t("allApproved")}
            </SubmitButton>
          </ActionForm>
        </span>
      </div>

      {data.noShows.length ? (
        <Alert tone="warning" title={t("noShowsTitle", { count: data.noShows.length })}>
          <ul className="mt-1 list-disc pl-5">
            {data.noShows.map((s) => (
              <li key={s.id}>
                {data.names.get(s.membershipId ?? "") ?? tr("someone")} ·{" "}
                {formatDate(local(s.startsAt).slice(0, 10))} {hhmm(s.startsAt)}–{hhmm(s.endsAt)}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {data.people.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("empty")}</p>
      ) : (
        data.people.map((p) => (
          <Card key={p.membershipId}>
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-baseline justify-between gap-2 text-base">
                <span>{p.name || tr("someone")}</span>
                <span className="text-muted-foreground text-sm font-normal">
                  {t("totals", { paid: dur(p.paid), scheduled: dur(p.scheduled) })}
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
                            {r.shift ? `${hhmm(r.shift.startsAt)}–${hhmm(r.shift.endsAt)}` : "—"}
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
                            {t(`status.${e.status}`)}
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
                        {e.managerNote ? <p className="text-sm">{e.managerNote}</p> : null}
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
