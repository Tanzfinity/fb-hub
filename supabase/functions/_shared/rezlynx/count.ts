// Turns RezLynx reservations into daily counts (spec §8.2). Pure: no Deno or Node APIs.
import type { DayCounts, Reservation } from "./types.ts";

/** `Limit` sent with every booking search (RezLynx's default is 200). */
export const SEARCH_LIMIT = 1000;

/** A reply holding exactly the requested number of records may have been cut short. */
export function isPartial(returned: number, limit: number): boolean {
  return limit > 0 && returned >= limit;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// RezLynx's documented date-times carry no offset ("2017-09-04T00:00:00"): they are the site's
// own local date and time, so the date part is already the London date.
const LOCAL_DATE_TIME = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/;

const londonFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The Europe/London calendar date (YYYY-MM-DD) of a date-time. */
export function londonDate(isoDateTime: string): string {
  const local = LOCAL_DATE_TIME.exec(isoDateTime);
  if (local) return local[1];
  const instant = new Date(isoDateTime);
  if (Number.isNaN(instant.getTime())) throw new Error("Invalid date-time");
  const parts = londonFormat.formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Calendar day arithmetic on YYYY-MM-DD (no time zone involved). */
function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/**
 * Counts for every day of the window, zero counts included.
 * - Only Bedroom bookings; Cancelled and NoShow are ignored.
 * - One room per BookRef + RoomPickID; guests = Guests entries, at least 1.
 * - Arrival on D: arrival date is D. Departure on D: departure date is D; a CheckedOut stay
 *   counts only on today (its departure day). `departures_left_rooms`: departures whose status
 *   is not CheckedOut ("still to leave" on today).
 * - In-house for the night of D: arrival ≤ D < departure and status PreArrival or Resident.
 */
export function countDays(
  reservations: Reservation[],
  window: { start: string; days: number },
  today: string,
): DayCounts[] {
  if (!DATE.test(window.start) || !DATE.test(today)) throw new Error("Invalid day");
  if (!Number.isInteger(window.days) || window.days < 0) throw new Error("Invalid window");

  const rooms = new Map<
    string,
    { arrival: string; departure: string; guests: number; status: Reservation["status"] }
  >();
  for (const r of reservations) {
    if (r.type !== "Bedroom" || r.status === "Cancelled" || r.status === "NoShow") continue;
    const key = `${r.bookRef}\u0000${r.roomPick}`;
    if (rooms.has(key)) continue;
    rooms.set(key, {
      arrival: londonDate(r.arrival),
      departure: londonDate(r.departure),
      guests: Math.max(1, r.guests),
      status: r.status,
    });
  }

  const out: DayCounts[] = [];
  for (let i = 0; i < window.days; i++) {
    const day = addDays(window.start, i);
    const c: DayCounts = {
      day,
      arrivals_rooms: 0,
      arrivals_guests: 0,
      departures_rooms: 0,
      departures_guests: 0,
      departures_left_rooms: 0,
      inhouse_rooms: 0,
      inhouse_guests: 0,
    };
    for (const r of rooms.values()) {
      if (r.arrival === day) {
        c.arrivals_rooms += 1;
        c.arrivals_guests += r.guests;
      }
      if (r.departure === day && (r.status !== "CheckedOut" || day === today)) {
        c.departures_rooms += 1;
        c.departures_guests += r.guests;
        if (r.status !== "CheckedOut") c.departures_left_rooms += 1;
      }
      if (
        (r.status === "PreArrival" || r.status === "Resident") &&
        r.arrival <= day &&
        day < r.departure
      ) {
        c.inhouse_rooms += 1;
        c.inhouse_guests += r.guests;
      }
    }
    out.push(c);
  }
  return out;
}
