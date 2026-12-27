import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { formatClock, formatDate, formatLongDate } from "@/core/time";
import { cn } from "@/lib/utils";
import { byDay, eventDays, monthWeeks, weekDays, type CalendarChoice } from "../calendar";
import type { EventRow, Space } from "../data";

type Props = {
  choice: CalendarChoice;
  events: EventRow[];
  spaces: Space[];
  today: string;
  base: string;
  /** People who take bookings can start one from a free day or room. */
  canBook: boolean;
};

const noon = (day: string) => new Date(`${day}T12:00:00Z`);
const weekday = (day: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(noon(day));
const shortDate = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`;

const LOOK: Record<string, string> = {
  confirmed: "border-success bg-success-tint border-solid",
  completed: "border-border bg-surface-muted border-solid",
  provisional: "border-warning bg-box-cream border-dashed",
  enquiry: "border-transparent",
};

async function Entry({
  event,
  room,
  day,
  today,
  base,
}: {
  event: EventRow;
  room: string | null;
  day: string;
  today: string;
  base: string;
}) {
  const t = await getTranslations("events");
  const days = eventDays(event);
  const status =
    event.status === "provisional" && event.hold_until
      ? t(event.hold_until < today ? "calendar.holdEnded" : "calendar.holdUntil", {
          date: shortDate(event.hold_until),
        })
      : t(`statuses.${event.status}`);
  return (
    <Link
      href={`${base}/${event.id}`}
      className={cn(
        "relative z-10 flex min-h-11 flex-col justify-center rounded-lg border-[1.5px] px-2 py-1 text-sm leading-[1.35] hover:underline",
        LOOK[event.status],
      )}
    >
      {room ? <span className="font-semibold break-words">{room}</span> : null}
      <span className={cn("break-words", !room && "font-semibold")}>{event.title}</span>
      <span className="text-muted-foreground">
        {day === days[0]
          ? `${formatClock(event.starts_at)}–${formatClock(event.ends_at)}`
          : t("calendar.continues")}
        {", "}
        {status}
      </span>
    </Link>
  );
}

function bookHref(base: string, day: string, room: string | null) {
  return `${base}/new?date=${day}${room ? `&room=${room}` : ""}`;
}

/** Month: one table for every room. Week: a row for each room, so a free room is an empty cell. */
export async function EventCalendar({ choice, events, spaces, today, base, canBook }: Props) {
  const t = await getTranslations("events.calendar");
  const roomName = new Map(spaces.map((s) => [s.id, s.name]));
  const nameOf = (e: EventRow) => (e.space_id ? (roomName.get(e.space_id) ?? null) : null);
  const weeks = choice.view === "month" ? monthWeeks(choice.date) : [weekDays(choice.date)];
  const inView = (day: string) =>
    choice.view === "week" || day.slice(0, 7) === choice.date.slice(0, 7);
  const map = byDay(events);
  const head = "bg-table-head border-border border-b px-2 py-2 text-left font-semibold";
  const cell = "border-border relative h-24 border-r border-b p-1.5 align-top last:border-r-0";

  const entries = (list: EventRow[], day: string, withRoom: boolean) =>
    list.length ? (
      <ul className="mt-1 flex flex-col gap-1">
        {list.map((e) => (
          <li key={e.id}>
            <Entry
              event={e}
              room={withRoom ? nameOf(e) : null}
              day={day}
              today={today}
              base={base}
            />
          </li>
        ))}
      </ul>
    ) : null;

  const days = weeks.flat().filter(inView);
  const listed = choice.view === "week" ? days : days.filter((d) => map.has(d));

  return (
    <>
      <div
        data-raised="plain"
        className="border-border bg-surface hidden overflow-hidden rounded-(--radius-box) border lg:block"
      >
        {choice.view === "month" ? (
          <table className="w-full table-fixed border-separate border-spacing-0">
            <caption className="sr-only">{t("monthCaption")}</caption>
            <thead>
              <tr>
                {weeks[0].map((d) => (
                  <th key={d} scope="col" className={head}>
                    {weekday(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week) => (
                <tr key={week[0]}>
                  {week.map((d) => {
                    const number = Number(d.slice(8));
                    const bookable = canBook && inView(d) && d >= today;
                    return (
                      <td
                        key={d}
                        className={cn(cell, !inView(d) && "bg-background text-muted-foreground")}
                      >
                        {bookable ? (
                          <Link
                            href={bookHref(base, d, choice.room)}
                            className="inline-block px-1 after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-[-3px]"
                          >
                            <DayNumber day={d} today={today} label={t("today")} number={number} />
                            <span className="sr-only">
                              , {t("bookDay", { date: formatDate(d) })}
                            </span>
                          </Link>
                        ) : (
                          <span className="px-1">
                            <DayNumber day={d} today={today} label={t("today")} number={number} />
                          </span>
                        )}
                        {inView(d) ? entries(map.get(d) ?? [], d, true) : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full table-fixed border-separate border-spacing-0">
            <caption className="sr-only">{t("weekCaption")}</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(head, "w-40")}>
                  {t("room")}
                </th>
                {weeks[0].map((d) => (
                  <th key={d} scope="col" className={head}>
                    {weekday(d)} {shortDate(d)}
                    {d === today ? <span className="block text-sm">{t("today")}</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weekRooms(spaces, events, choice.room).map((room) => (
                <tr key={room?.id ?? "none"}>
                  <th scope="row" className={cn(cell, "px-3 text-left font-semibold")}>
                    <span className="break-words">{room?.name ?? t("noRoom")}</span>
                    {room?.capacity_seated ? (
                      <span className="text-muted-foreground block text-sm font-normal">
                        {t("seats", { count: room.capacity_seated })}
                      </span>
                    ) : null}
                  </th>
                  {weeks[0].map((d) => {
                    const list = (map.get(d) ?? []).filter(
                      (e) => e.space_id === (room?.id ?? null),
                    );
                    return (
                      <td key={d} className={cell}>
                        {canBook &&
                        room &&
                        !room.archived_at &&
                        d >= today &&
                        list.every((e) => e.status === "enquiry") ? (
                          <Link
                            href={bookHref(base, d, room.id)}
                            className="text-muted-foreground after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-[-3px]"
                          >
                            {t("free")}
                            <span className="sr-only">
                              , {t("bookRoom", { room: room.name, date: formatDate(d) })}
                            </span>
                          </Link>
                        ) : null}
                        {entries(list, d, false)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div
        data-raised="plain"
        className="border-border bg-surface rounded-(--radius-box) border lg:hidden"
      >
        {listed.length === 0 ? (
          <p className="text-muted-foreground px-5 py-4">{t("nothing")}</p>
        ) : (
          <ul>
            {listed.map((d) => (
              <li key={d} className="border-border border-b px-4 py-3 last:border-b-0">
                <h2 className="font-semibold">
                  {formatLongDate(noon(d))}
                  {d === today ? `, ${t("today").toLowerCase()}` : ""}
                </h2>
                {entries(map.get(d) ?? [], d, true) ?? (
                  <p className="text-muted-foreground">{t("nothingDay")}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function DayNumber({
  day,
  today,
  label,
  number,
}: {
  day: string;
  today: string;
  label: string;
  number: number;
}) {
  return day === today ? (
    <span className="font-bold">
      {number} {label}
    </span>
  ) : (
    <>{number}</>
  );
}

/** Rooms in use, archived rooms that still have a booking, and a last row for bookings without a room. */
function weekRooms(spaces: Space[], events: EventRow[], room: string | null): (Space | null)[] {
  const used = new Set(events.map((e) => e.space_id));
  const rows: (Space | null)[] = spaces.filter(
    (s) => (!s.archived_at || used.has(s.id)) && (!room || s.id === room),
  );
  return !room && used.has(null) ? [...rows, null] : rows;
}
