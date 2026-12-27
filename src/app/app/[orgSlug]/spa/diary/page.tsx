import type { Metadata } from "next";
import { OtherPropertyLine } from "@/components/other-property-line";
import { PreviousNext } from "@/components/ui/previous-next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatClock, formatDate, formatLongDate, londonToday, nowMs } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { quarterHourSlots } from "@/modules/spa/booking";
import { ToneBadge } from "@/modules/spa/components/booking-tone";
import { DiaryBoard } from "@/modules/spa/components/diary-board";
import { DiaryKey } from "@/modules/spa/components/diary-grid";
import { BookingPanel } from "@/modules/spa/components/booking-panel";
import { OpenBookingFromHash } from "@/modules/spa/components/open-booking";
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

const dateLink = "text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline";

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
  const tc = await getTranslations("common");
  const base = `/app/${ws.organisation.slug}/spa`;
  const today = londonToday();
  const date = dateSchema.safeParse(sp.date).success ? String(sp.date) : today;
  const view = sp.view === "week" ? "week" : "day";
  const by = sp.by === "room" ? "room" : "therapist";

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <EmptyState title={ts("noProperty")} />
      </div>
    );
  }
  const supabase = await createClient();
  const from = view === "week" ? mondayOf(date) : date;
  const days = view === "week" ? 7 : 1;
  const canBook = can(ws, "spa.book");
  const free = canBook ? uuidParam(sp.free) : undefined;
  // The form opens from "New booking", from a free time or an empty place in the diary.
  const booking =
    canBook &&
    (sp.book === "1" ||
      [sp.free, sp.treatment, sp.start, sp.therapist, sp.room].some((v) => v !== undefined));
  const href = (o: { date?: string; view?: string; by?: string; book?: boolean }) =>
    `${base}/diary?${new URLSearchParams({
      date: o.date ?? date,
      view: o.view ?? view,
      by: o.by ?? by,
      ...((o.book ?? booking) ? { book: "1" } : {}),
    })}`;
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
      Object.entries({ date, view, by, book: "1", ...o }).filter((e): e is [string, string] =>
        Boolean(e[1]),
      ),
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
        title={t("title")}
        description={t("description")}
        actions={
          canBook && !booking ? (
            <Button asChild>
              <Link href={`${href({ book: true })}#spa-book`}>{t("bookTitle")}</Link>
            </Button>
          ) : undefined
        }
      />
      <SpaTabs ws={ws} />
      {!setup.failed && setup.treatments.length === 0 ? (
        <OtherPropertyLine ws={ws} what="treatments" />
      ) : null}
      {setup.failed || staff.failed ? <Alert tone="danger">{ts("loadFailed")}</Alert> : null}
      {appts.error ? <Alert tone="danger">{tb("bookingsFailed")}</Alert> : null}
      {frame ? null : <Alert tone="danger">{tb("frameFailed")}</Alert>}

      {canBook && !booking ? (
        <OpenBookingFromHash href={`${href({ book: true })}#spa-book`} />
      ) : null}
      {booking ? (
        <TintBox
          id="spa-book"
          heading="h2"
          tone="mauve"
          title={t("bookTitle")}
          description={t("bookBody")}
          className="scroll-mt-24"
        >
          <BoxBody className="gap-6">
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
                  <input type="hidden" name="book" value="1" />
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
                                className="border-border bg-surface hover:bg-surface-muted inline-flex min-h-11 items-center rounded-(--radius-button) border px-3 text-sm font-semibold tabular-nums"
                                aria-label={t("freeSlot", {
                                  time,
                                  therapists: s.therapist_ids?.length ?? 0,
                                  rooms: s.room_ids?.length ?? 0,
                                })}
                              >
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
            <Button asChild variant="secondary" className="self-start">
              <Link href={href({ book: false })}>{tc("cancel")}</Link>
            </Button>
          </BoxBody>
        </TintBox>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <nav aria-label={t("dateNav")} className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="font-bold">
            {view === "week"
              ? t("weekOf", { date: formatDate(from) })
              : formatLongDate(new Date(`${date}T12:00:00Z`))}
          </span>
          <PreviousNext
            previous={{
              href: href({ date: addDays(date, -step) }),
              label: view === "week" ? t("prevWeek") : t("prevDay"),
            }}
            next={{
              href: href({ date: addDays(date, step) }),
              label: view === "week" ? t("nextWeek") : t("nextDay"),
            }}
          />
          <Link className={dateLink} href={href({ date: today })}>
            {t("today")}
          </Link>
        </nav>
        <div className="flex flex-wrap items-center gap-x-8">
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
        </div>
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
          <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />
        )
      ) : (
        // Every booking of the week is shown: none waits behind "Show more".
        <TintBox heading="h2" tone="peach" title={t("weekOf", { date: formatDate(from) })}>
          {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
            const window = londonWindow(d, 1);
            const list = diaryCards(appointments.filter((a) => startsWithin(a, window)));
            const blocked = blocks.filter((b) => overlaps(b, window));
            return (
              <section key={d} aria-labelledby={`spa-day-${d}`}>
                <h3
                  id={`spa-day-${d}`}
                  className="border-border bg-surface-muted flex justify-between gap-3 border-t px-5 py-2 font-semibold"
                >
                  {formatLongDate(new Date(`${d}T12:00:00Z`))}
                  <span className="text-muted-foreground tabular-nums">{list.length}</span>
                </h3>
                {list.length ? (
                  <ul
                    aria-label={formatDate(d)}
                    className="divide-border border-border divide-y border-t"
                  >
                    {list.map(({ lead: a, guests, clash }) => (
                      <li key={a.id}>
                        <ListRow
                          href={`${base}/appointments/${a.id}`}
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
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground border-border border-t px-5 py-2.5">
                    {t("nothingBooked")}
                  </p>
                )}
                {blocked.length ? (
                  <p className="text-muted-foreground border-border border-t px-5 py-2.5 text-sm">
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
        </TintBox>
      )}
      <DiaryKey />

      {needsYou.length ? (
        <ListRows raised title={t("needsYou")} count={needsRead ? needsYou.length : undefined}>
          {needsYou.map(({ appointment: a, problems }) => (
            <ListRow
              key={a.id}
              href={`${base}/appointments/${a.id}`}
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
        <p className="text-muted-foreground">
          {needsRead ? t("needsNothing") : tb("needsUnknown")}
        </p>
      )}
      {connection ? (
        <p className="text-muted-foreground">
          {t("bookingSystem")}.{" "}
          {t("connected", {
            status: t(`connection.${connection.status}`),
            when: connection.last_synced_at
              ? formatDate(connection.last_synced_at.slice(0, 10))
              : t("never"),
          })}
        </p>
      ) : null}
    </div>
  );
}
