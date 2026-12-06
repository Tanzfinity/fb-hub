import { formatClock, formatDateTime, londonToday } from "@/core/time";
import type { PmsDailyFigures } from "./queries";

/** One property's hotel figures for one London date. */
export type DayFigures = PmsDailyFigures;

/** Figures older than this show "Last updated HH:mm" instead of the plain sync time. */
export const STALE_AFTER_MS = 3 * 60 * 60 * 1000;

/** Occupancy as a whole percent ("72%"); null when rooms to sell is not set. */
export function occupancyLabel(pct: number | null): string | null {
  return pct === null ? null : `${Math.round(pct)}%`;
}

/** Whether figures synced at `syncedAt` are more than 3 hours old at `now` (ms). */
export function isStale(syncedAt: string, now: number): boolean {
  return now - Date.parse(syncedAt) > STALE_AFTER_MS;
}

/** Rows keyed by their London date (YYYY-MM-DD). */
export function figuresByDay<T extends { day: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map((r) => [r.day, r]));
}

/** When figures synced, London time: "HH:mm" today, "DD/MM/YYYY, HH:mm" on an earlier day. */
export function syncTime(syncedAt: string, now: number): string {
  const sameDay = londonToday(new Date(syncedAt)) === londonToday(new Date(now));
  return sameDay ? formatClock(syncedAt) : formatDateTime(syncedAt);
}

/**
 * Whether Today shows the hotel figures card: when the property has figures, or when the
 * person can set up the hotel system (they get the empty card with its settings link). A
 * property with no hotel system otherwise shows nothing, instead of "No figures yet" forever.
 */
export function showTodayCard(rows: readonly unknown[] | null, canManage: boolean): boolean {
  if (!rows) return false;
  return rows.length > 0 || canManage;
}
