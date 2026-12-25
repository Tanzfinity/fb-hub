/** Enquiries from the website form: which rooms could take one, and how long it has waited (pure). */
import { londonLocalToIso } from "@/core/time";
import { eventDays } from "./calendar";
import type { EventStatus, EventType } from "./constants";
import type { Space } from "./data";

export type EnquiryStatus = "new" | "booked" | "declined" | "spam";
export const ENQUIRY_COLUMNS =
  "id, location_id, ref, status, event_type, wanted_on, date_flexible, start_time, guests, name, email, phone, company, message, event_id, answered_at, created_at";
export type Enquiry = {
  id: string;
  location_id: string;
  ref: string;
  status: EnquiryStatus;
  event_type: EventType;
  wanted_on: string;
  date_flexible: boolean;
  start_time: string | null;
  guests: number;
  name: string;
  email: string;
  phone: string;
  company: string | null;
  message: string | null;
  event_id: string | null;
  answered_at: string | null;
  created_at: string;
};

type Room = Pick<Space, "id" | "name" | "capacity_seated" | "capacity_standing" | "archived_at">;
export type RoomBooking = {
  space_id: string | null;
  status: EventStatus | (string & {});
  starts_at: string;
  ends_at: string;
  hold_until: string | null;
};
export type RoomsForDay = {
  state: "none_set_up" | "all" | "some" | "too_small" | "taken";
  /** Free and big enough. `holds` is null when the room has no size; seats when they are enough. */
  free: { name: string; holds: number | null; standing: boolean }[];
  total: number;
  /** When nothing is free: a room that is big enough and only held. */
  held: { name: string; until: string | null } | null;
};

/** The bookings that take a room; an enquiry never does. */
export const ROOM_TAKERS: EventStatus[] = ["provisional", "confirmed", "completed"];

export function roomsForDay(
  spaces: Room[],
  bookings: RoomBooking[],
  day: string,
  guests: number,
): RoomsForDay {
  const rooms = spaces.filter((s) => !s.archived_at);
  const size = (r: Room) => Math.max(r.capacity_seated ?? 0, r.capacity_standing ?? 0) || null;
  const fits = (r: Room) => (size(r) ?? Infinity) >= guests;
  const that = bookings.filter(
    (b) => (ROOM_TAKERS as string[]).includes(b.status) && eventDays(b).includes(day),
  );
  const of = (r: Room) => that.filter((b) => b.space_id === r.id);
  const open = rooms.filter((r) => of(r).length === 0);
  const free = open.filter(fits).map((r) => {
    const seated = (r.capacity_seated ?? 0) >= guests;
    return {
      name: r.name,
      holds: seated ? r.capacity_seated : size(r),
      standing: !seated && size(r) !== null,
    };
  });
  const answer = { free, total: rooms.length, held: null };
  if (!rooms.length) return { ...answer, state: "none_set_up" };
  if (free.length) return { ...answer, state: free.length === rooms.length ? "all" : "some" };
  const onHold = rooms.find(
    (r) => fits(r) && of(r).length > 0 && of(r).every((b) => b.status === "provisional"),
  );
  return {
    ...answer,
    state: open.length || !rooms.some(fits) ? "too_small" : "taken",
    held: onHold ? { name: onHold.name, until: of(onHold)[0].hold_until } : null,
  };
}

const HOUR = 3_600_000;

/** How long ago it came in. Late after 24 hours, the same as the reminder in the Action Centre. */
export function received(createdAt: string, now: number) {
  const n = Math.max(0, Math.floor((now - Date.parse(createdAt)) / HOUR));
  const late = n >= 24;
  if (n < 1) return { late, unit: "now" as const, n: 0 };
  return n < 72
    ? { late, unit: "hours" as const, n }
    : { late, unit: "days" as const, n: Math.floor(n / 24) };
}

/** Times to start a booking with: the time asked for (or noon), for five hours. */
export function bookingTimes(day: string, startTime: string | null) {
  const starts_at = londonLocalToIso(`${day}T${(startTime ?? "12:00").slice(0, 5)}`)!;
  return {
    starts_at,
    ends_at: new Date(Date.parse(starts_at) + 5 * HOUR).toISOString(),
  };
}
