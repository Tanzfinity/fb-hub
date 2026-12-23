import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CalendarDays, CircleAlert, Clock, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatClock, formatDate, formatLongDate, londonToday, nowMs } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { quarterHourSlots } from "@/modules/spa/booking";
import { ToneBadge } from "@/modules/spa/components/booking-tone";
import { DiaryBoard } from "@/modules/spa/components/diary-board";
import { DiaryKey } from "@/modules/spa/components/diary-grid";
import { BookingPanel } from "@/modules/spa/components/booking-panel";
import { ImportForm } from "@/modules/spa/components/forms";
import {
  loadAppointments,
  loadBookingConnection,
  loadDiaryFrame,
  loadPackages,
  loadPeople,
  loadSetupLists,
  loadTherapists,
  londonWindow,
} from "@/modules/spa/data";
import { diaryHours } from "@/modules/spa/dept-day";
import {
  blockTimes,
  bookingTone,
  clashes,
  diaryCards,
  hasColumn,
  londonTime,
  overlaps,
  startsWithin,
  withNeeds,
} from "@/modules/spa/diary";
import { dateSchema, timeSchema } from "@/modules/spa/schemas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidParam = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : undefined);

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.diary");
  return { title: t("title") };
}

/** Monday of the week holding `date` (London days). */
function mondayOf(date: string) {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
}

/** The spa diary (board Spa 1): day or week, by therapist or by room. */
export default async function SpaDiaryPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/spa/diary">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  const t = await getTranslations("spa.diary");
  const ts = await getTranslations("spa");
  const tb = await getTranslations("spa.board");
  const base = `/app/${ws.organisation.slug}/spa`;
  const today = londonToday();
  const date = dateSchema.safeParse(sp.date).success ? String(sp.date) : today;
  const view = sp.view === "week" ? "week" : "day";
  const by = sp.by === "room" ? "room" : "therapist";
  const href = (o: { date?: string; view?: string; by?: string }) =>
    `${base}/diary?${new URLSearchParams({ date: o.date ?? date, view: o.view ?? view, by: o.by ?? by })}`;

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
        <EmptyState icon={Sparkles} title={ts("noProperty")} />
      </div>
    );
  }
  const supabase = await createClient();
  const from = view === "week" ? mondayOf(date) : date;
  const days = view === "week" ? 7 : 1;
  const canBook = can(ws, "spa.book");
  const free = canBook ? uuidParam(sp.free) : undefined;
  const [setup, staff, appts, connection, frame, pkgs, availability] = await Promise.all([
    loadSetupLists(ws, supabase, current.id),
    loadTherapists(ws, supabase),
    loadAppointments(ws, supabase, current.id, londonWindow(from, days)),
    loadBookingConnection(ws, supabase, current.id),
    loadDiaryFrame(ws, supabase, current.id, from, days),
    canBook
      ? loadPackages(ws, supabase, current.id)
      : Promise.resolve({ failed: false, packages: [] }),
    free
      ? supabase.rpc("spa_availability", {
          p_org: ws.organisation.id,
          p_location: current.id,
          p_on: date,
          p_treatment: free,
        })
      : Promise.resolve({ data: null, error: null }),
  ]);
  const appointments = appts.data ?? [];
  const rooms = setup.rooms.filter((r) => !r.archived_at);
  const treatments = setup.treatments.filter((tr) => !tr.archived_at);
  const treatmentName = new Map(setup.treatments.map((tr) => [tr.id, tr.name]));
  // Somebody who gives no treatments any more still has their old bookings under their own name.
  const known = new Set(staff.therapists.map((p) => p.id));
  const others = [...appointments, ...(frame?.blocks ?? [])]
    .map((x) => x.therapist_id)
    .filter((id) => id !== null && !known.has(id)) as string[];
  const read = new Map(
    others.length && !staff.failed
      ? (await loadPeople(ws, supabase, others)).people.map((p) => [p.id, p.name])
      : [],
  );
  const former = [...new Set(others)].map((id) => ({
    id,
    name: read.get(id) ?? tb("nameUnknown"),
    gone: true,
  }));
  const people = [...staff.therapists, ...former];
  const therapistName = new Map(people.map((p) => [p.id, p.name]));
  const roomName = new Map(setup.rooms.map((r) => [r.id, r.name]));
  const boardTreatments = setup.treatments.map((tr) => ({
    id: tr.id,
    name: tr.name,
    minutes: tr.minutes,
    needsTherapist: tr.needs_therapist,
    roomKinds: tr.room_kinds,
    archived: tr.archived_at !== null,
  }));
  const needsRead = !appts.error && !setup.failed;
  const needsYou = clashes(withNeeds(appointments, boardTreatments));
  const noTherapist = new Set(
    needsYou.filter((x) => x.problems.includes("noTherapist")).map((x) => x.appointment.id),
  );
  const openHours = frame?.hoursOn(date) ?? null;
  const blocks = frame?.blocks ?? [];
  const { dayStart, dayEnd } = diaryHours(
    {
      day: date,
      shifts: null,
      openHours,
      blocks: blocks.filter((b) => hasColumn(b, by, setup.rooms)),
    },
    appointments,
  );
  const step = view === "week" ? 7 : 1;
  const defaultTurnover = setup.settings?.default_turnover_minutes ?? 0;
  const bookAt = (o: Record<string, string | undefined>) =>
    `${base}/diary?${new URLSearchParams(
      Object.entries({ date, view, by, ...o }).filter((e): e is [string, string] => Boolean(e[1])),
    )}#spa-book`;
  const prefill = {
    treatmentId: uuidParam(sp.treatment),
    start: timeSchema.safeParse(sp.start).success ? String(sp.start) : undefined,
    therapistId: uuidParam(sp.therapist),
    roomId: uuidParam(sp.room),
  };
  const slots = quarterHourSlots(availability.data ?? []);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date(`${date}T12:00:00Z`))} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <SpaTabs ws={ws} />
      {setup.failed || staff.failed ? <Alert tone="danger">{ts("loadFailed")}</Alert> : null}
      {appts.error ? <Alert tone="danger">{tb("bookingsFailed")}</Alert> : null}
      {frame ? null : <Alert tone="danger">{tb("frameFailed")}</Alert>}

      <div className="flex flex-wrap items-center gap-3">
        <LinkTabs
          label={t("viewLabel")}
          tabs={[
            { href: href({ view: "day" }), label: t("day"), active: view === "day" },
            { href: href({ view: "week" }), label: t("week"), active: view === "week" },
          ]}
        />
        {view === "day" ? (
          <LinkTabs
            label={t("byLabel")}
            tabs={[
              {
                href: href({ by: "therapist" }),
                label: t("byTherapist"),
                active: by === "therapist",
              },
              { href: href({ by: "room" }), label: t("byRoom"), active: by === "room" },
            ]}
          />
        ) : null}
        <nav aria-label={t("dateNav")} className="flex flex-wrap items-center gap-2 text-sm">
          <Link
            className="text-accent-text min-h-11 content-center font-semibold sm:min-h-0"
            href={href({ date: addDays(date, -step) })}
          >
            {view === "week" ? t("prevWeek") : t("prevDay")}
          </Link>
          <Link
            className="text-accent-text min-h-11 content-center font-semibold sm:min-h-0"
            href={href({ date: today })}
          >
            {t("today")}
          </Link>
          <Link
            className="text-accent-text min-h-11 content-center font-semibold sm:min-h-0"
            href={href({ date: addDays(date, step) })}
          >
            {view === "week" ? t("nextWeek") : t("nextDay")}
          </Link>
        </nav>
      </div>

      {appts.error ? null : view === "day" ? (
        appointments.length || staff.therapists.length || rooms.length ? (
          <DiaryBoard
            // Another day or view is another diary: nothing half-done is carried over.
            key={`${date}-${by}`}
            orgSlug={ws.organisation.slug}
            base={base}
            locationId={current.id}
            day={date}
            by={by}
            appointments={appointments}
            blocks={blocks}
            therapists={people}
            rooms={setup.rooms.map((r) => ({
              id: r.id,
              name: r.name,
              kind: r.kind,
              capacity: r.capacity,
              gone: r.archived_at !== null,
            }))}
            treatments={boardTreatments}
            openHours={openHours}
            closed={frame?.closedOn(date) ?? false}
            dayStart={dayStart}
            dayEnd={dayEnd}
            nowTime={date === today ? formatClock(new Date(nowMs()).toISOString()) : undefined}
            can={{ book: canBook, block: can(ws, "spa.block"), manage: can(ws, "spa.manage") }}
          />
        ) : (
          <EmptyState icon={CalendarDays} title={t("emptyTitle")} body={t("emptyBody")} />
        )
      ) : (
        <div className="flex flex-col gap-4">
          {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
            const window = londonWindow(d, 1);
            const list = diaryCards(appointments.filter((a) => startsWithin(a, window)));
            const blocked = blocks.filter((b) => overlaps(b, window));
            return (
              <section key={d} aria-labelledby={`spa-day-${d}`} className="flex flex-col gap-2">
                <SectionHeading
                  id={`spa-day-${d}`}
                  title={formatLongDate(new Date(`${d}T12:00:00Z`))}
                  count={list.length}
                />
                {list.length ? (
                  <ListRows label={formatDate(d)}>
                    {list.map(({ lead: a, guests, clash }) => (
                      <ListRow
                        key={a.id}
                        href={`${base}/appointments/${a.id}`}
                        icon={clash ? CircleAlert : CalendarDays}
                        tone={clash ? "danger" : "accent"}
                        title={`${londonTime(a.starts_at)} · ${guests > 1 ? tb("guests", { name: a.guest_name ?? t("importedGuest"), n: guests }) : (a.guest_name ?? t("importedGuest"))}`}
                        meta={[
                          a.treatment_id
                            ? treatmentName.get(a.treatment_id)
                            : t("needsMapping", { code: a.unmapped_code ?? "" }),
                          a.therapist_id
                            ? therapistName.get(a.therapist_id)
                            : noTherapist.has(a.id)
                              ? t("noTherapist")
                              : null,
                          a.room_id ? roomName.get(a.room_id) : t("noRoom"),
                          a.source === "integration" ? t("imported") : null,
                          clash ? t("clash") : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        trailing={
                          <ToneBadge tone={bookingTone(a)} label={tb(`tone.${bookingTone(a)}`)} />
                        }
                      />
                    ))}
                  </ListRows>
                ) : (
                  <p className="text-muted-foreground text-sm">{t("nothingBooked")}</p>
                )}
                {blocked.length ? (
                  <p className="text-muted-foreground text-sm">
                    <span className="text-foreground font-semibold">{tb("blocked")}</span>{" "}
                    {blocked
                      .map((b) => {
                        const line = {
                          name:
                            (b.room_id
                              ? roomName.get(b.room_id)
                              : therapistName.get(b.therapist_id ?? "")) ?? tb("nameUnknown"),
                          ...blockTimes(b, d, tb),
                        };
                        return b.reason
                          ? tb("blockLineReason", { ...line, reason: b.reason })
                          : tb("blockLine", line);
                      })
                      .join("; ")}
                  </p>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
      <DiaryKey />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="spa-needs" className="flex flex-col gap-3">
          <SectionHeading
            id="spa-needs"
            title={t("needsYou")}
            count={needsRead ? needsYou.length : undefined}
          />
          {needsYou.length ? (
            <ListRows label={t("needsYou")}>
              {needsYou.map(({ appointment: a, problems }) => (
                <ListRow
                  key={a.id}
                  href={`${base}/appointments/${a.id}`}
                  icon={CircleAlert}
                  tone={a.clash ? "danger" : "warning"}
                  title={`${formatDate(londonToday(new Date(a.starts_at)))} ${londonTime(a.starts_at)} · ${a.guest_name ?? t("importedGuest")}`}
                  meta={[
                    a.clash ? t("clash") : null,
                    a.unmapped_code ? t("needsMapping", { code: a.unmapped_code }) : null,
                    problems.includes("noTherapist") ? t("noTherapist") : null,
                    !a.room_id ? t("noRoom") : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
              ))}
            </ListRows>
          ) : (
            <p className="text-muted-foreground text-sm">
              {needsRead ? t("needsNothing") : tb("needsUnknown")}
            </p>
          )}
        </section>
        <Card>
          <CardHeader>
            <CardTitle>{t("bookingSystem")}</CardTitle>
            <CardDescription>
              {connection
                ? t("connected", {
                    status: t(`connection.${connection.status}`),
                    when: connection.last_synced_at
                      ? formatDate(connection.last_synced_at.slice(0, 10))
                      : t("never"),
                  })
                : t("notConnected")}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-muted-foreground text-sm">{t("importRules")}</p>
            {connection?.status === "active" &&
            can(ws, "spa.manage") &&
            can(ws, "integrations.manage") ? (
              <ImportForm orgSlug={ws.organisation.slug} locationId={current.id} />
            ) : null}
          </CardContent>
        </Card>
      </div>

      {canBook ? (
        <Card id="spa-book" className="scroll-mt-24">
          <CardHeader>
            <CardTitle>{t("bookTitle")}</CardTitle>
            <CardDescription>{t("bookBody")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {pkgs.failed ? <Alert tone="danger">{ts("loadFailed")}</Alert> : null}
            {treatments.length && rooms.length ? (
              <>
                <form
                  method="get"
                  action={`${base}/diary#spa-book`}
                  className="flex flex-col gap-3 sm:flex-row sm:items-end"
                >
                  <input type="hidden" name="date" value={date} />
                  <input type="hidden" name="view" value={view} />
                  <input type="hidden" name="by" value={by} />
                  <div className="flex-1">
                    <Field id="spa-free-treatment" label={t("freeTreatment")}>
                      <Select name="free" defaultValue={free ?? ""} required>
                        <option value="" disabled>
                          {t("freeChoose")}
                        </option>
                        {treatments.map((tr) => (
                          <option key={tr.id} value={tr.id}>
                            {tr.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <Button type="submit" variant="secondary" size="md">
                    {t("freeShow")}
                  </Button>
                </form>
                {free ? (
                  availability.error ? (
                    <Alert tone="danger">{t("freeFailed")}</Alert>
                  ) : slots.length ? (
                    <section aria-labelledby="spa-free" className="flex flex-col gap-2">
                      <h3 id="spa-free" className="text-sm font-semibold">
                        {t("freeTitle", {
                          treatment: treatmentName.get(free) ?? "",
                          date: formatDate(date),
                        })}
                      </h3>
                      <ul className="flex flex-wrap gap-2">
                        {slots.map((s) => {
                          const time = londonTime(s.starts_at);
                          return (
                            <li key={s.starts_at}>
                              <Link
                                href={bookAt({
                                  free,
                                  treatment: free,
                                  start: time,
                                  therapist: s.therapist_ids?.[0],
                                  room: s.room_ids?.[0],
                                })}
                                className="border-border bg-surface hover:bg-surface-muted inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm font-semibold tabular-nums"
                                aria-label={t("freeSlot", {
                                  time,
                                  therapists: s.therapist_ids?.length ?? 0,
                                  rooms: s.room_ids?.length ?? 0,
                                })}
                              >
                                <Clock className="size-4" aria-hidden />
                                {time}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ) : (
                    <p className="text-muted-foreground text-sm">{t("freeNone")}</p>
                  )
                ) : null}
                <BookingPanel
                  key={JSON.stringify(prefill) + date}
                  orgSlug={ws.organisation.slug}
                  locationId={current.id}
                  date={date}
                  treatments={treatments.map((tr) => ({
                    id: tr.id,
                    name: tr.name,
                    minutes: tr.minutes,
                    guests: tr.guests,
                    needsTherapist: tr.needs_therapist,
                    turnover: tr.turnover_minutes ?? defaultTurnover,
                    pricePence: tr.price_pence,
                  }))}
                  packages={pkgs.packages.map((p) => ({
                    id: p.id,
                    name: p.name,
                    pricePence: p.price_pence,
                    items: p.items,
                  }))}
                  therapists={staff.therapists}
                  rooms={rooms.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity }))}
                  prefill={prefill}
                  canOverride={can(ws, "spa.manage")}
                />
              </>
            ) : (
              <p className="text-muted-foreground text-sm">{t("setupFirst")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
