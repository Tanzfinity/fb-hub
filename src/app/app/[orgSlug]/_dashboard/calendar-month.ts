import "server-only";
import { getTranslations } from "next-intl/server";
import type { Workspace } from "@/core/tenancy";
import type { PropertyScope } from "@/core/properties";
import { formatClock, formatDate } from "@/core/time";
import { initialsOf } from "@/components/app-shell/initials";
import { loadCalendar } from "./data";
import { calendarMonth } from "./shape";
import { longDate, monthTitle } from "./format";
import type { CalendarCellView, CalendarDayView, CalendarMonthView } from "./calendar-view";

/**
 * One month of the overview calendar, ready to show: the grid, each day's list (labels
 * already translated) and whether events and leave apply. Null when the person may see
 * neither. Used by the card's first render and by the month action.
 */
export async function buildCalendarMonth(
  ws: Workspace,
  scope: PropertyScope,
  today: string,
  month: string,
): Promise<CalendarMonthView | null> {
  const [t, { events, leave }] = await Promise.all([
    getTranslations("app.dashboard.calendar"),
    loadCalendar(ws, scope, month),
  ]);
  if (events.error === "hidden" && leave.error === "hidden") return null;

  const { weeks, byDay } = calendarMonth(month, events.data ?? [], leave.data ?? []);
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
  return {
    month,
    title: monthTitle(month),
    cells,
    days,
    initialDay: today.slice(0, 7) === month ? today : `${month}-01`,
    showEvents: events.error !== "hidden",
    showLeave: leave.error !== "hidden",
    failed: events.error === "failed" || leave.error === "failed",
  };
}
