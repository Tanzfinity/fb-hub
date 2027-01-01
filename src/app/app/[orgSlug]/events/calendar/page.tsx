import type { Metadata } from "next";
import { OtherPropertyLine } from "@/components/other-property-line";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app-shell/page-header";
import { DateSteps } from "@/components/ui/date-steps";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { Button, buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { departmentCover } from "@/core/department-kind";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { eventsWorkspace } from "@/modules/events/access";
import {
  CALENDAR_VIEWS,
  addDays,
  londonDayStart,
  monthWeeks,
  onDays,
  parseCalendar,
  step,
  weekDays,
  type CalendarChoice,
} from "@/modules/events/calendar";
import { EventCalendar } from "@/modules/events/components/event-calendar";
import { EventsLimit } from "@/modules/events/components/events-limit";
import { EVENT_COLUMNS, loadSpaces, type EventRow } from "@/modules/events/data";
import { isReader, listAccess } from "@/modules/events/reader-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.calendar");
  return { title: t("title") };
}

export default async function EventsCalendarPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/events/calendar">) {
  const { orgSlug } = await params;
  const today = londonToday();
  const asked = parseCalendar(await searchParams, today);
  const signedIn = await getWorkspace(orgSlug);
  requireModule(signedIn, "events");
  const [{ current }, cover] = await Promise.all([
    getCurrentProperty(signedIn),
    departmentCover(signedIn),
  ]);
  const { ws, limited } = eventsWorkspace(signedIn, cover, current?.id ?? null);
  const base = `/app/${ws.organisation.slug}/events`;
  const manager = can(ws, "events.manage");
  const access = {
    manager,
    sheets: can(ws, "events.sheets"),
    view: can(ws, "events.view"),
    menu: can(ws, "events.menu"),
    invoices: can(ws, "events.invoices"),
  };
  // Someone with only shared sheets has no calendar to see: their list is the Events page.
  if (isReader(access)) redirect(base);
  const { allStatuses } = listAccess(access);
  const t = await getTranslations("events");
  const td = await getTranslations("common.dates");

  const days = asked.view === "month" ? monthWeeks(asked.date).flat() : weekDays(asked.date);
  const from = londonDayStart(days[0]);
  const until = londonDayStart(addDays(days[days.length - 1], 1));
  const supabase = await createClient();
  const [{ data, error }, { spaces, failed }] = await Promise.all([
    fetchAll<EventRow>((a, b) => {
      let q = supabase
        .from("ev_events")
        .select(EVENT_COLUMNS)
        .eq("organisation_id", ws.organisation.id)
        .in(
          "status",
          allStatuses
            ? ["enquiry", "provisional", "confirmed", "completed"]
            : ["confirmed", "completed"],
        )
        .lt("starts_at", until)
        .gt("ends_at", from);
      if (current) q = q.eq("location_id", current.id);
      return q.order("starts_at").order("id").range(a, b) as unknown as PromiseLike<{
        data: EventRow[] | null;
        error: null;
      }>;
    }),
    loadSpaces(supabase, ws.organisation.id, current?.id ?? null),
  ]);

  // A room of another property (the address keeps it when the property changes) is ignored.
  const known = failed || spaces.some((s) => s.id === asked.room);
  const choice: CalendarChoice = { ...asked, room: known ? asked.room : null };
  const events = onDays(data ?? [], days).filter((e) => !choice.room || e.space_id === choice.room);

  const href = (c: Partial<CalendarChoice>) => {
    const next = { ...choice, ...c };
    const q = new URLSearchParams();
    if (next.view === "week") q.set("view", "week");
    if (next.date !== today) q.set("date", next.date);
    if (next.room) q.set("room", next.room);
    const s = q.toString();
    return `${base}/calendar${s ? `?${s}` : ""}`;
  };
  const title =
    choice.view === "month"
      ? new Intl.DateTimeFormat("en-GB", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(`${choice.date}T12:00:00Z`))
      : t("calendar.weekOf", { date: formatDate(days[0]) });
  const rooms = spaces.filter((s) => !s.archived_at || s.id === choice.room);
  const canBook = manager && Boolean(current);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("calendar.title")}
        description={allStatuses ? t("calendar.descriptionAll") : t("calendar.description")}
        actions={
          canBook ? (
            <Button asChild>
              <Link href={`${base}/new`}>{t("new")}</Link>
            </Button>
          ) : undefined
        }
      />
      <EventsTabs ws={ws} />
      {!error && !choice.room && events.length === 0 ? (
        <OtherPropertyLine ws={ws} what="events" />
      ) : null}
      {limited ? <EventsLimit failed={cover.failed} /> : null}
      {error || failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      <section aria-labelledby="calendar-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 print:hidden">
          <DateSteps
            as="h2"
            id="calendar-heading"
            previous={{
              href: href({ date: step(choice.view, choice.date, -1) }),
              label: t(`calendar.previousOf.${choice.view}`),
            }}
            next={{
              href: href({ date: step(choice.view, choice.date, 1) }),
              label: t(`calendar.nextOf.${choice.view}`),
            }}
            now={
              (
                choice.view === "month"
                  ? choice.date.slice(0, 7) === today.slice(0, 7)
                  : days.includes(today)
              )
                ? null
                : {
                    href: href({ date: today }),
                    label: td(choice.view === "month" ? "thisMonth" : "thisWeek"),
                  }
            }
            pick={{ href: href({}), name: "date", value: choice.date }}
          >
            {title}
          </DateSteps>
          <div className="flex flex-wrap items-center gap-3">
            {rooms.length > 1 ? (
              // The key closes the list once a room is chosen.
              <details key={choice.room ?? "all"} className="relative">
                <summary
                  className={cn(
                    buttonVariants({ variant: "secondary" }),
                    "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
                  )}
                >
                  {rooms.find((s) => s.id === choice.room)?.name ?? t("calendar.allRooms")}
                </summary>
                <ul className="border-border bg-surface absolute left-0 z-20 mt-1 min-w-52 rounded-(--radius-box) border py-2 shadow-lg lg:right-0 lg:left-auto">
                  {[{ id: null, name: t("calendar.allRooms") }, ...rooms].map((s) => (
                    <li key={s.id ?? "all"}>
                      <Link
                        href={href({ room: s.id })}
                        aria-current={s.id === choice.room ? "true" : undefined}
                        className="hover:bg-surface-muted flex min-h-11 items-center px-4 aria-[current]:font-bold"
                      >
                        {s.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {CALENDAR_VIEWS.map((v) => (
              <Button key={v} asChild variant={v === choice.view ? "primary" : "secondary"}>
                <Link
                  href={href({ view: v })}
                  aria-current={v === choice.view ? "true" : undefined}
                >
                  {t(`calendar.${v}`)}
                </Link>
              </Button>
            ))}
          </div>
        </div>
        {error ? null : (
          <EventCalendar
            choice={choice}
            events={events}
            spaces={spaces}
            today={today}
            base={base}
            canBook={canBook}
          />
        )}
        <p className="text-muted-foreground text-sm">
          {allStatuses ? t("calendar.keyAll") : t("calendar.key")}
        </p>
      </section>
    </div>
  );
}
