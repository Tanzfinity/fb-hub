// Fixture data for the mock providers. Invented, data-minimised examples: no names, contact
// details, booking references from real systems, health information or card data. They do
// not describe any vendor's file or API format.
import type { ExternalRecord } from "../types.ts";

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Room and guest counts per day (the counts-only rule of the RezLynx connection). */
export const pmsDays = (today: string): ExternalRecord[] =>
  [
    [0, 12, 21, 9, 15, 4, 48, 83],
    [1, 15, 26, 12, 20, 0, 51, 90],
    [2, 7, 11, 18, 31, 0, 40, 70],
  ].map(([d, ar, ag, dr, dg, dl, ir, ig]) => ({
    externalType: "pms_day",
    externalId: addDays(today, d),
    entityType: "pms_daily_figure",
    data: {
      day: addDays(today, d),
      arrivals_rooms: ar,
      arrivals_guests: ag,
      departures_rooms: dr,
      departures_guests: dg,
      departures_left_rooms: dl,
      inhouse_rooms: ir,
      inhouse_guests: ig,
    },
  }));

/** Takings per hour (net, in pence), covers and transactions. */
export const eposHours = (today: string): ExternalRecord[] =>
  [
    [12, 48_250, 31, 22],
    [13, 61_900, 40, 29],
    [18, 92_400, 52, 34],
  ].map(([h, net, covers, tx]) => ({
    externalType: "sale_hour",
    externalId: `${today}T${String(h).padStart(2, "0")}`,
    entityType: "sales_hour",
    data: {
      hour_start: `${today}T${String(h).padStart(2, "0")}:00`,
      net_pence: net,
      covers,
      transactions: tx,
    },
  }));

/** Table reservations: when, how many and status only. */
export const tableReservations = (today: string): ExternalRecord[] =>
  [
    ["MOCK-RES-1001", 0, "12:30", 2, "confirmed"],
    ["MOCK-RES-1002", 0, "19:00", 6, "confirmed"],
    ["MOCK-RES-1003", 1, "13:00", 4, "cancelled"],
  ].map(([id, d, time, party, status]) => ({
    externalType: "reservation",
    externalId: String(id),
    entityType: "table_reservation",
    data: {
      date: addDays(today, Number(d)),
      time: String(time),
      party_size: Number(party),
      status: String(status),
    },
  }));

/**
 * Spa appointments: slot, length, treatment code, status and, for two, therapist and room
 * references. Never health or consultation data. MOCK-SPA-504 carries an extra free-text
 * field, as some systems send one: the import must drop it. MOCK-SPA-505 has a code no
 * treatment uses, so it imports as "needs mapping".
 */
export const spaAppointments = (today: string): ExternalRecord[] =>
  (
    [
      [
        "MOCK-SPA-501",
        "10:00",
        60,
        "MASSAGE_60",
        "booked",
        "Practice Therapist",
        "Treatment room 1",
      ],
      [
        "MOCK-SPA-502",
        "11:30",
        30,
        "FACIAL_30",
        "booked",
        "Practice Therapist",
        "Treatment room 2",
      ],
      ["MOCK-SPA-503", "15:00", 90, "RITUAL_90", "cancelled", null, null],
      [
        "MOCK-SPA-504",
        "16:00",
        60,
        "MASSAGE_60",
        "booked",
        null,
        null,
        "Invented note the import must drop",
      ],
      ["MOCK-SPA-505", "17:00", 45, "UNKNOWN_99", "booked", null, null],
    ] as const
  ).map(([id, start, minutes, code, status, therapist, room, notes]) => ({
    externalType: "spa_booking",
    externalId: id,
    entityType: "spa_appointment",
    data: {
      date: today,
      start,
      duration_minutes: minutes,
      treatment_code: code,
      status,
      ...(therapist ? { therapist_ref: therapist } : {}),
      ...(room ? { room_ref: room } : {}),
      ...(notes ? { notes } : {}),
    },
  }));

/** Suppliers from an accounting system: business names and VAT status only. */
export const accountingSuppliers = (): ExternalRecord[] =>
  [
    ["MOCK-SUP-1", "Example Fresh Produce Ltd", true],
    ["MOCK-SUP-2", "Example Linen Services", true],
    ["MOCK-SUP-3", "Example Local Bakery", false],
  ].map(([id, name, vat]) => ({
    externalType: "supplier",
    externalId: String(id),
    entityType: "supplier",
    data: { name: String(name), vat_registered: Boolean(vat) },
  }));
