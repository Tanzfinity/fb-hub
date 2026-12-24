/**
 * Pure shaping for the overview cards: database rows in, the figures a card shows out.
 * Dates are London calendar dates (YYYY-MM-DD). No database, no translations.
 */
import {
  countByArea,
  filterActionItems,
  type ActionArea,
  type ActionItem,
} from "@/core/action-centre";
import { addDays, isoToLondonLocal } from "@/core/time";
import { shiftStatus } from "@/modules/rota/shift-status";
import type { PmsDailyFigures } from "@/modules/pms/queries";
import type { FoodSafetyRow } from "@/modules/reporting/insights";

/** Whole-number percentage, or null when nothing was due. */
function pctOf(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/** Seven London dates: the six days before `today` and today ("back"), or today and the next six. */
export function weekWindow(today: string, direction: "back" | "ahead"): string[] {
  const start = direction === "back" ? addDays(today, -6) : today;
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export type PmsDay = { day: string; occupied: number; arrivals: number; departures: number };

/** Rooms occupied, arriving and departing per day, added up over the properties in scope. */
export function pmsByDay(rows: PmsDailyFigures[], days: string[]): PmsDay[] {
  return days.map((day) => {
    const own = rows.filter((r) => r.day === day);
    const sum = (k: "inhouse_rooms" | "arrivals_rooms" | "departures_rooms") =>
      own.reduce((n, r) => n + (Number(r[k]) || 0), 0);
    return {
      day,
      occupied: sum("inhouse_rooms"),
      arrivals: sum("arrivals_rooms"),
      departures: sum("departures_rooms"),
    };
  });
}

export type PmsPill = { kind: "occupancy"; pct: number } | { kind: "inHouse"; rooms: number };

/**
 * Today's arrivals and departures. The pill is occupancy for one property (when the hotel
 * system knows the rooms to sell) or rooms occupied across all properties. Null with no
 * figures for today.
 */
export function pmsToday(
  rows: PmsDailyFigures[],
  today: string,
  scopeMode: "one" | "all",
): { arrivals: number; departures: number; pill: PmsPill | null } | null {
  const own = rows.filter((r) => r.day === today);
  if (own.length === 0) return null;
  const [sum] = pmsByDay(own, [today]);
  let pill: PmsPill | null = null;
  if (scopeMode === "all") pill = { kind: "inHouse", rooms: sum.occupied };
  else if (own.length === 1 && own[0].occupancy_pct !== null)
    pill = { kind: "occupancy", pct: Math.round(Number(own[0].occupancy_pct)) };
  return { arrivals: sum.arrivals, departures: sum.departures, pill };
}

/** Forecast covers per day; null (not 0) on a day nobody forecast. */
export function coversByDay(
  rows: { day: string; covers: number | null }[],
  days: string[],
): { day: string; covers: number | null }[] {
  return days.map((day) => {
    const known = rows.filter((r) => r.day === day && r.covers !== null);
    return {
      day,
      covers: known.length ? known.reduce((n, r) => n + Number(r.covers), 0) : null,
    };
  });
}

/** Events starting today: how many, guests in all (final numbers when given) and the largest. */
export function eventsToday(
  rows: { event_type: string; guests: number; final_guests: number | null }[],
): { count: number; guests: number; largest: { type: string; guests: number } | null } {
  let largest: { type: string; guests: number } | null = null;
  let guests = 0;
  for (const r of rows) {
    const n = r.final_guests ?? r.guests;
    guests += n;
    if (!largest || n > largest.guests) largest = { type: r.event_type, guests: n };
  }
  return { count: rows.length, guests, largest };
}

export type ShiftRow = {
  id: string;
  membership_id: string | null;
  starts_at: string;
  ends_at: string;
  /** The job on the shift ("Commis chef"), when the rota gives one. */
  role_label?: string | null;
};
export type EntryRow = {
  id: string;
  shift_id: string | null;
  membership_id: string;
  clock_in_at: string;
  clock_out_at: string | null;
};

/**
 * People on shift now (working, on a break or not clocked in yet, as "Working today" counts
 * them), how many of those are late (not clocked in; null without time & attendance) and the
 * people on today's rota.
 */
export function shiftCounts(
  shifts: ShiftRow[],
  entries: EntryRow[],
  now: string,
  timeOn: boolean,
  extra: { onLeave?: ReadonlySet<string>; openBreaks?: ReadonlySet<string> } = {},
): { onShiftNow: number; late: number | null; onRotaToday: number } {
  const onNow = new Set<string>();
  const late = new Set<string>();
  const rota = new Set<string>();
  for (const s of shifts) {
    if (!s.membership_id) continue;
    rota.add(s.membership_id);
    const entry = entries.find(
      (e) => e.shift_id === s.id || (!e.shift_id && e.membership_id === s.membership_id),
    );
    const status = shiftStatus(s, {
      now,
      timeOn,
      onLeave: extra.onLeave?.has(s.membership_id) ?? false,
      entry,
      breakOpen: !!entry && (extra.openBreaks?.has(entry.id) ?? false),
    });
    if (status === "working" || status === "break" || status === "notIn")
      onNow.add(s.membership_id);
    if (status === "notIn") late.add(s.membership_id);
  }
  return { onShiftNow: onNow.size, late: timeOn ? late.size : null, onRotaToday: rota.size };
}

/** Today's checklists done, as a percentage; null when none are due. */
export function checksPercent(rows: { run_status: string | null }[]): number | null {
  return pctOf(rows.filter((r) => r.run_status === "completed").length, rows.length);
}

/** Per-day checks: done on time when the report gives it, otherwise done. */
export function checksDaily(
  daily: { date: string; due: number; completed: number; on_time?: number }[],
): { day: string; pct: number | null; onTime: boolean }[] {
  return daily.map((d) => ({
    day: d.date,
    pct: pctOf(d.on_time ?? d.completed, d.due),
    onTime: d.on_time !== undefined,
  }));
}

export type Ratio = { done: number; due: number; pct: number | null };

/** Today's opening or closing checklists done out of due. */
export function categoryToday(
  rows: { category: string; run_status: string | null }[],
  category: "opening" | "closing",
): Ratio {
  const own = rows.filter((r) => r.category === category);
  const done = own.filter((r) => r.run_status === "completed").length;
  return { done, due: own.length, pct: pctOf(done, own.length) };
}

/**
 * Action Centre items in scope (`null` ids = every property; items with no property show
 * everywhere), split into open and snoozed, with urgent (critical, open) and per-area counts.
 */
export function actionSummary(
  items: ActionItem[],
  locationIds: string[] | null,
  now: number,
): {
  open: ActionItem[];
  snoozed: ActionItem[];
  urgent: number;
  byArea: Record<ActionArea, number>;
} {
  const ids = locationIds ? new Set(locationIds) : null;
  const inScope = items.filter((i) => !ids || !i.location_id || ids.has(i.location_id));
  const { open, snoozed } = filterActionItems(inScope, {}, now);
  return {
    open,
    snoozed,
    urgent: open.filter((i) => i.severity === 1).length,
    byArea: countByArea(open, now),
  };
}

export type CalEvent = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  space: string | null;
  guests: number;
};
export type CalLeave = {
  id: string;
  name: string;
  type: string | null;
  startsOn: string;
  endsOn: string;
};
export type CalItem = ({ kind: "event" } & CalEvent) | ({ kind: "leave" } & CalLeave);
export type CalCell = { day: string; inMonth: boolean; count: number };

/** Monday-based weekday (0 = Monday) of a YYYY-MM-DD date. */
function weekday(date: string): number {
  return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/**
 * A month as Monday-first weeks with item counts, and the items per day. An event or leave
 * that spans several days is listed on each day it covers inside the month.
 */
export function calendarMonth(
  month: string,
  events: CalEvent[],
  leave: CalLeave[],
): { weeks: CalCell[][]; byDay: Record<string, CalItem[]> } {
  const first = `${month}-01`;
  const last = addDays(`${addDays(first, 32).slice(0, 7)}-01`, -1);
  const byDay: Record<string, CalItem[]> = {};
  const put = (from: string, to: string, item: CalItem) => {
    const start = from < first ? first : from;
    const end = to > last ? last : to;
    for (let d = start; d <= end; d = addDays(d, 1)) (byDay[d] ??= []).push(item);
  };
  for (const e of events) {
    const from = isoToLondonLocal(e.startsAt).slice(0, 10);
    // An event ending at midnight belongs to the day before.
    const end = isoToLondonLocal(new Date(Date.parse(e.endsAt) - 1).toISOString()).slice(0, 10);
    put(from, end < from ? from : end, { kind: "event", ...e });
  }
  for (const l of leave) put(l.startsOn, l.endsOn, { kind: "leave", ...l });

  const weeks: CalCell[][] = [];
  const gridEnd = addDays(last, 6 - weekday(last));
  for (let d = addDays(first, -weekday(first)); d <= gridEnd; d = addDays(d, 7)) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const day = addDays(d, i);
        return { day, inMonth: day.slice(0, 7) === month, count: byDay[day]?.length ?? 0 };
      }),
    );
  }
  return { weeks, byDay };
}

/**
 * Food safety records done on the day they were due over the last 7 days: temperature
 * checks (equipment-days with a reading) and cleaning done on time, plus checklists on time
 * when given. A summary of records, not a compliance rating.
 */
export function foodSafetyScore(
  props: FoodSafetyRow[],
  checks?: { due: number; onTime: number },
): {
  pct: number | null;
  temperatures: Ratio;
  cleaning: Ratio;
  deliveries: { total: number; problems: number };
} {
  const sum = (k: keyof FoodSafetyRow) => props.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  const tDone = sum("equipment_days_logged");
  const tDue = sum("equipment_days");
  const cDone = sum("cleaning_done");
  const cDue = sum("cleaning_due");
  const temperatures = { done: tDone, due: tDue, pct: pctOf(tDone, tDue) };
  const cleaning = { done: cDone, due: cDue, pct: pctOf(cDone, cDue) };
  return {
    pct: foodSafetyPct({ temperatures, cleaning }, checks),
    temperatures,
    cleaning,
    deliveries: {
      total: sum("deliveries"),
      problems: sum("deliveries_rejected") + sum("deliveries_with_issue"),
    },
  };
}

/**
 * The food safety figure from its parts: temperatures, cleaning and (when known) checks on
 * time, all done over all due. The overview works it out in the browser once the
 * temperatures and cleaning arrive, with the checks the page already read.
 */
export function foodSafetyPct(
  parts: { temperatures: Ratio; cleaning: Ratio },
  checks?: { due: number; onTime: number } | null,
): number | null {
  return pctOf(
    parts.temperatures.done + parts.cleaning.done + (checks?.onTime ?? 0),
    parts.temperatures.due + parts.cleaning.due + (checks?.due ?? 0),
  );
}
