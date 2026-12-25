/** Events calendar: which days to show and which events fall on them (pure, London days). */
import { z } from "zod";
import { isoToLondonLocal, londonLocalToIso } from "@/core/time";

export const CALENDAR_VIEWS = ["month", "week"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];
export type CalendarChoice = { view: CalendarView; date: string; room: string | null };

/** An event that ends before this hour counts as part of the evening before. */
const NIGHT_ENDS_AT = 6;

const toUtc = (day: string) => new Date(`${day}T00:00:00Z`);
const toDay = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(day: string, n: number): string {
  const d = toUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return toDay(d);
}

/** A real day between 2000 and 2100, or null. */
export function parseDay(value: unknown): string | null {
  if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return null;
  const d = toUtc(value);
  return Number.isNaN(d.getTime()) || toDay(d) !== value ? null : value;
}

/** The view, day and room in the address; anything wrong falls back to this month, all rooms. */
export function parseCalendar(
  params: Record<string, string | string[] | undefined>,
  today: string,
): CalendarChoice {
  const room = z.uuid().safeParse(params.room);
  return {
    view: params.view === "week" ? "week" : "month",
    date: parseDay(params.date) ?? today,
    room: room.success ? room.data : null,
  };
}

/** Monday to Sunday of the week that holds this day. */
export function weekDays(day: string): string[] {
  const monday = addDays(day, -((toUtc(day).getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** The weeks (Monday first) that cover this day's month. */
export function monthWeeks(day: string): string[][] {
  const month = day.slice(0, 7);
  const weeks: string[][] = [];
  for (let week = weekDays(`${month}-01`); ; week = weekDays(addDays(week[0], 7))) {
    if (weeks.length > 0 && week[0].slice(0, 7) !== month) return weeks;
    weeks.push(week);
  }
}

/** The day to open for the month or week before or after. */
export function step(view: CalendarView, day: string, by: 1 | -1): string {
  if (view === "week") return addDays(day, by * 7);
  const d = toUtc(`${day.slice(0, 7)}-01`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return toDay(d);
}

/** The London days an event is on. A party that ends in the small hours stays on its own day. */
export function eventDays(e: { starts_at: string; ends_at: string }): string[] {
  const first = isoToLondonLocal(e.starts_at).slice(0, 10);
  const end = isoToLondonLocal(e.ends_at);
  let last = end.slice(0, 10);
  if (last > first && Number(end.slice(11, 13)) < NIGHT_ENDS_AT) last = addDays(last, -1);
  const days: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Events under each of their days, earliest first. */
export function byDay<T extends { starts_at: string; ends_at: string }>(
  events: T[],
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const e of [...events].sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    for (const day of eventDays(e)) {
      const list = map.get(day);
      if (list) list.push(e);
      else map.set(day, [e]);
    }
  }
  return map;
}

/** Events that show on at least one of these days (a late party can end on the first of them). */
export function onDays<T extends { starts_at: string; ends_at: string }>(
  events: T[],
  days: string[],
): T[] {
  const shown = new Set(days);
  return events.filter((e) => eventDays(e).some((d) => shown.has(d)));
}

/** Midnight at the start of a London day, as UTC. */
export function londonDayStart(day: string): string {
  return londonLocalToIso(`${day}T00:00`)!;
}
