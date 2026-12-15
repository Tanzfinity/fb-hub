import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CalendarDays, CircleAlert, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { DiaryDay, DiaryKey } from "@/modules/spa/components/diary-grid";
import { BookForm, ImportForm } from "@/modules/spa/components/forms";
import {
  loadAppointments,
  loadBookingConnection,
  loadSetupLists,
  loadTherapists,
  londonWindow,
} from "@/modules/spa/data";
import { londonTime } from "@/modules/spa/diary";
import { dateSchema } from "@/modules/spa/schemas";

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
  const [setup, staff, appts, connection] = await Promise.all([
    loadSetupLists(ws, supabase, current.id),
    loadTherapists(ws, supabase),
    loadAppointments(ws, supabase, current.id, londonWindow(from, days)),
    loadBookingConnection(ws, supabase, current.id),
  ]);
  const appointments = appts.data ?? [];
  const rooms = setup.rooms.filter((r) => !r.archived_at);
  const treatments = setup.treatments.filter((tr) => !tr.archived_at);
  const treatmentName = new Map(setup.treatments.map((tr) => [tr.id, tr.name]));
  const therapistName = new Map(staff.therapists.map((p) => [p.id, p.name]));
  const roomName = new Map(setup.rooms.map((r) => [r.id, r.name]));
  const needsYou = appointments.filter(
    (a) =>
      a.status !== "cancelled" &&
      a.status !== "no_show" &&
      (a.clash || a.unmapped_code || !a.therapist_id || !a.room_id),
  );
  const times = appointments.map((a) => londonTime(a.starts_at));
  const ends = appointments.map((a) => londonTime(a.ends_at));
  const dayStart = [...times, "08:00"].sort()[0].slice(0, 2) + ":00";
  const lastEnd = [...ends, "20:00"].sort().at(-1) ?? "20:00";
  const dayEnd = `${String(Math.min(23, Number(lastEnd.slice(0, 2)) + 1)).padStart(2, "0")}:00`;
  const step = view === "week" ? 7 : 1;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date(`${date}T12:00:00Z`))} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <SpaTabs ws={ws} />
      {appts.error || setup.failed || staff.failed ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : null}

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

      {view === "day" ? (
        appointments.length || staff.therapists.length || rooms.length ? (
          <DiaryDay
            base={base}
            appointments={appointments}
            by={by}
            therapists={staff.therapists}
            rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
            treatmentName={treatmentName}
            dayStart={dayStart}
            dayEnd={dayEnd}
          />
        ) : (
          <EmptyState icon={CalendarDays} title={t("emptyTitle")} body={t("emptyBody")} />
        )
      ) : (
        <div className="flex flex-col gap-4">
          {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
            const window = londonWindow(d, 1);
            const list = appointments.filter(
              (a) => a.starts_at >= window.start && a.starts_at < window.end,
            );
            return (
              <section key={d} aria-labelledby={`spa-day-${d}`} className="flex flex-col gap-2">
                <SectionHeading
                  id={`spa-day-${d}`}
                  title={formatLongDate(new Date(`${d}T12:00:00Z`))}
                  count={list.length}
                />
                {list.length ? (
                  <ListRows label={formatDate(d)}>
                    {list.map((a) => (
                      <ListRow
                        key={a.id}
                        href={`${base}/appointments/${a.id}`}
                        icon={a.clash ? CircleAlert : CalendarDays}
                        tone={a.clash ? "danger" : "accent"}
                        title={`${londonTime(a.starts_at)} · ${a.guest_name ?? t("importedGuest")}`}
                        meta={[
                          a.treatment_id
                            ? treatmentName.get(a.treatment_id)
                            : t("needsMapping", { code: a.unmapped_code ?? "" }),
                          a.therapist_id ? therapistName.get(a.therapist_id) : t("noTherapist"),
                          a.room_id ? roomName.get(a.room_id) : t("noRoom"),
                          a.source === "integration" ? t("imported") : null,
                          a.clash ? t("clash") : null,
                          a.status !== "booked" ? t(`statusShort.${a.status}`) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      />
                    ))}
                  </ListRows>
                ) : (
                  <p className="text-muted-foreground text-sm">{t("nothingBooked")}</p>
                )}
              </section>
            );
          })}
        </div>
      )}
      <DiaryKey />

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="spa-needs" className="flex flex-col gap-3">
          <SectionHeading id="spa-needs" title={t("needsYou")} count={needsYou.length} />
          {needsYou.length ? (
            <ListRows label={t("needsYou")}>
              {needsYou.map((a) => (
                <ListRow
                  key={a.id}
                  href={`${base}/appointments/${a.id}`}
                  icon={CircleAlert}
                  tone={a.clash ? "danger" : "warning"}
                  title={`${formatDate(londonToday(new Date(a.starts_at)))} ${londonTime(a.starts_at)} · ${a.guest_name ?? t("importedGuest")}`}
                  meta={[
                    a.clash ? t("clash") : null,
                    a.unmapped_code ? t("needsMapping", { code: a.unmapped_code }) : null,
                    !a.therapist_id ? t("noTherapist") : null,
                    !a.room_id ? t("noRoom") : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
              ))}
            </ListRows>
          ) : (
            <p className="text-muted-foreground text-sm">{t("needsNothing")}</p>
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

      {can(ws, "spa.book") ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("bookTitle")}</CardTitle>
            <CardDescription>{t("bookBody")}</CardDescription>
          </CardHeader>
          <CardContent>
            {treatments.length && rooms.length && staff.therapists.length ? (
              <BookForm
                orgSlug={ws.organisation.slug}
                locationId={current.id}
                date={date}
                treatments={treatments}
                therapists={staff.therapists}
                rooms={rooms}
              />
            ) : (
              <p className="text-muted-foreground text-sm">{t("setupFirst")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
