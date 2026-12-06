// RezLynx (Guestline) types shared by the pms-sync Edge Function (Deno) and Vitest (Node).
// A Reservation holds counts and dates only: no names, contacts, room numbers or costs.

export const BOOKING_STATUSES = [
  "PreArrival",
  "Resident",
  "Cancelled",
  "CheckedOut",
  "NoShow",
] as const;

export type Reservation = {
  bookRef: string;
  roomPick: number;
  /** RezLynx BookingType: "Bedroom", "Function", "Nra" or "Master". */
  type: string;
  status: (typeof BOOKING_STATUSES)[number];
  /** RezLynx date-time as sent, e.g. "2017-09-04T00:00:00". */
  arrival: string;
  departure: string;
  /** Number of entries in the reservation's Guests list (may be 0). */
  guests: number;
};

export type DayCounts = {
  day: string;
  arrivals_rooms: number;
  arrivals_guests: number;
  departures_rooms: number;
  departures_guests: number;
  departures_left_rooms: number;
  inhouse_rooms: number;
  inhouse_guests: number;
};
