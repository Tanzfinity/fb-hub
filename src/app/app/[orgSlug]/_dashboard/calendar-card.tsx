import { getTranslations } from "next-intl/server";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "@/components/ui/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { formatClock, formatDate } from "@/core/time";
import { initialsOf } from "@/components/app-shell/initials";
import type { DashCtx } from "./registry";
import { loadCalendar } from "./data";
import { calendarMonth } from "./shape";
import { longDate, monthTitle, shiftMonth, WEEKDAY_HEADS } from "./format";
import { CalendarView, type CalendarCellView, type CalendarDayView } from "./calendar-view";

/** Events and approved leave for a month, with the chosen day's list. */
export async function CalendarCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today, month } = ctx;
  const t = await getTranslations("app.dashboard.calendar");
  const { events, leave } = await loadCalendar(ws, scope, month);
  if (events.error === "hidden" && leave.error === "hidden") return null;

  const { weeks, byDay } = calendarMonth(month, events.data ?? [], leave.data ?? []);
  const href = (m: string) => {
    const q = new URLSearchParams({ ...ctx.query, month: m });
    return `/app/${ws.organisation.slug}?${q.toString()}`;
  };
  const cells: CalendarCellView[][] = weeks.map((w) =>
    w.map((c) => ({
      day: c.day,
      dayNumber: Number(c.day.slice(8)),
      inMonth: c.inMonth,
      isToday: c.day === today,
      count: c.count,
      ariaLabel: t("dayLabel", { date: longDate(c.day), count: c.count }),
    })),
  );
  const days: Record<string, CalendarDayView> = {};
  for (const c of weeks.flat()) {
    if (!c.inMonth) continue;
    const items = byDay[c.day] ?? [];
    days[c.day] = {
      heading: longDate(c.day),
      countText: t("items", { count: items.length }),
      items: items.map((i) =>
        i.kind === "event"
          ? {
              id: i.id,
              kind: "event",
              initials: t("eventInitials"),
              title: i.title,
              line: i.space
                ? t("eventLine", {
                    space: i.space,
                    guests: i.guests,
                    time: formatClock(i.startsAt),
                  })
                : t("eventLineNoSpace", { guests: i.guests, time: formatClock(i.startsAt) }),
            }
          : {
              id: i.id,
              kind: "leave",
              initials: initialsOf(i.name),
              title: i.name,
              line: t("leaveLine", {
                type: i.type ?? t("leaveType"),
                range:
                  i.startsOn === i.endsOn
                    ? formatDate(i.startsOn)
                    : `${formatDate(i.startsOn)} – ${formatDate(i.endsOn)}`,
              }),
            },
      ),
    };
  }
  const initialDay = today.slice(0, 7) === month ? today : `${month}-01`;
  const failed = events.error === "failed" || leave.error === "failed";

  return (
    <Card className="h-full">
      <CardHeader
        className="pb-2"
        action={
          <ul className="text-muted-foreground flex gap-3 text-xs">
            {events.error !== "hidden" ? (
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="bg-primary size-2.5 rounded-[3px]" />
                {t("events")}
              </li>
            ) : null}
            {leave.error !== "hidden" ? (
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="bg-tint-foreground size-2.5 rounded-full" />
                {t("leave")}
              </li>
            ) : null}
          </ul>
        }
      >
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {failed ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}
        <div className="flex items-center justify-between md:w-[calc((100%-1.25rem)*1.35/2.35)]">
          <Link
            href={href(shiftMonth(month, -1))}
            aria-label={t("previous")}
            className="text-muted-foreground hover:bg-surface-muted flex size-9 items-center justify-center rounded-md"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Link>
          <h3 className="text-sm font-bold">{monthTitle(month)}</h3>
          <Link
            href={href(shiftMonth(month, 1))}
            aria-label={t("next")}
            className="text-muted-foreground hover:bg-surface-muted flex size-9 items-center justify-center rounded-md"
          >
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        </div>
        <CalendarView
          key={month}
          weeks={cells}
          days={days}
          initialDay={initialDay}
          weekdays={WEEKDAY_HEADS}
          gridLabel={monthTitle(month)}
        />
      </CardContent>
    </Card>
  );
}
