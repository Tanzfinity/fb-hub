import { describe, expect, it } from "vitest";
import { countDays, isPartial, londonDate, SEARCH_LIMIT } from "./count.ts";
import type { DayCounts, Reservation } from "./types.ts";

// Date-times in the documented RezLynx format (no offset, e.g. "2017-09-04T00:00:00").
function res(over: Partial<Reservation> & Pick<Reservation, "bookRef">): Reservation {
  return {
    roomPick: 1,
    type: "Bedroom",
    status: "PreArrival",
    arrival: "2026-07-01T00:00:00",
    departure: "2026-07-02T00:00:00",
    guests: 1,
    ...over,
  };
}

function zero(day: string): DayCounts {
  return {
    day,
    arrivals_rooms: 0,
    arrivals_guests: 0,
    departures_rooms: 0,
    departures_guests: 0,
    departures_left_rooms: 0,
    inhouse_rooms: 0,
    inhouse_guests: 0,
  };
}

describe("countDays", () => {
  it("counts arrivals, departures and in-house per spec rules", () => {
    const reservations = [
      res({
        bookRef: "BK1",
        arrival: "2026-07-01T00:00:00",
        departure: "2026-07-03T00:00:00",
        guests: 2,
      }),
      res({
        bookRef: "BK2",
        status: "Resident",
        arrival: "2026-06-30T00:00:00",
        departure: "2026-07-02T00:00:00",
        guests: 1,
      }),
      res({
        bookRef: "BK3",
        arrival: "2026-07-02T00:00:00",
        departure: "2026-07-03T00:00:00",
        guests: 3,
      }),
    ];
    expect(countDays(reservations, { start: "2026-07-01", days: 3 }, "2026-07-01")).toEqual([
      {
        day: "2026-07-01",
        arrivals_rooms: 1,
        arrivals_guests: 2,
        departures_rooms: 0,
        departures_guests: 0,
        departures_left_rooms: 0,
        inhouse_rooms: 2,
        inhouse_guests: 3,
      },
      {
        day: "2026-07-02",
        arrivals_rooms: 1,
        arrivals_guests: 3,
        departures_rooms: 1,
        departures_guests: 1,
        departures_left_rooms: 1,
        inhouse_rooms: 2,
        inhouse_guests: 5,
      },
      {
        day: "2026-07-03",
        arrivals_rooms: 0,
        arrivals_guests: 0,
        departures_rooms: 2,
        departures_guests: 5,
        departures_left_rooms: 2,
        inhouse_rooms: 0,
        inhouse_guests: 0,
      },
    ]);
  });

  it("excludes Cancelled, NoShow and non-Bedroom types", () => {
    const reservations = [
      res({ bookRef: "C1", status: "Cancelled" }),
      res({ bookRef: "N1", status: "NoShow" }),
      res({ bookRef: "F1", type: "Function" }),
      res({ bookRef: "R1", type: "Nra" }),
      res({ bookRef: "M1", type: "Master" }),
    ];
    // Every day of the window is returned, zero counts included.
    expect(countDays(reservations, { start: "2026-07-01", days: 2 }, "2026-07-01")).toEqual([
      zero("2026-07-01"),
      zero("2026-07-02"),
    ]);
  });

  it("counts one room per BookRef+RoomPickID and guests from the Guests list, at least 1", () => {
    const reservations = [
      res({ bookRef: "BK1", roomPick: 1, guests: 2 }),
      res({ bookRef: "BK1", roomPick: 1, guests: 2 }), // the same line from a second search
      res({ bookRef: "BK1", roomPick: 2, guests: 0 }), // empty Guests list counts as 1
    ];
    const [d1] = countDays(reservations, { start: "2026-07-01", days: 1 }, "2026-07-01");
    expect(d1.arrivals_rooms).toBe(2);
    expect(d1.arrivals_guests).toBe(3);
    expect(d1.inhouse_rooms).toBe(2);
    expect(d1.inhouse_guests).toBe(3);
  });

  it("counts checked-out guests in today's departures but not in departures_left_rooms", () => {
    const reservations = [
      res({
        bookRef: "OUT",
        status: "CheckedOut",
        arrival: "2026-06-29T00:00:00",
        departure: "2026-07-01T00:00:00",
        guests: 2,
      }),
      res({
        bookRef: "STAY",
        status: "Resident",
        arrival: "2026-06-30T00:00:00",
        departure: "2026-07-01T00:00:00",
        guests: 1,
      }),
    ];
    const [today] = countDays(reservations, { start: "2026-07-01", days: 1 }, "2026-07-01");
    expect(today.departures_rooms).toBe(2);
    expect(today.departures_guests).toBe(3);
    expect(today.departures_left_rooms).toBe(1);
    expect(today.inhouse_rooms).toBe(0);
  });

  it("never counts a checked-out stay as in-house", () => {
    const reservations = [
      res({
        bookRef: "EARLY",
        status: "CheckedOut",
        arrival: "2026-06-30T00:00:00",
        departure: "2026-07-03T00:00:00",
      }),
    ];
    const days = countDays(reservations, { start: "2026-07-01", days: 3 }, "2026-07-01");
    expect(days.map((d) => d.inhouse_rooms)).toEqual([0, 0, 0]);
  });

  it("uses the London date across the clocks change (29/03/2026)", () => {
    // RezLynx's documented date-times carry no offset: they are the site's own date.
    expect(londonDate("2026-03-29T00:00:00")).toBe("2026-03-29");
    expect(londonDate("2026-03-29T00:30:00")).toBe("2026-03-29");
    // Before the change (01:00 GMT) London is on GMT.
    expect(londonDate("2026-03-29T00:30:00Z")).toBe("2026-03-29");
    expect(londonDate("2026-03-28T23:30:00Z")).toBe("2026-03-28");
    // After the change London is on BST: 23:30 UTC is already the next day in London.
    expect(londonDate("2026-03-29T23:30:00Z")).toBe("2026-03-30");
    expect(londonDate("2026-03-30T00:30:00+01:00")).toBe("2026-03-30");
    // 00:30+01:00 on 29/03 is 23:30 UTC on 28/03, when London was still on GMT.
    expect(londonDate("2026-03-29T00:30:00+01:00")).toBe("2026-03-28");

    const reservations = [
      res({ bookRef: "DST", arrival: "2026-03-29T00:30:00", departure: "2026-03-30T00:00:00" }),
    ];
    const [d] = countDays(reservations, { start: "2026-03-29", days: 1 }, "2026-03-29");
    expect(d.arrivals_rooms).toBe(1);
    expect(d.inhouse_rooms).toBe(1);
  });

  it("walks calendar days across the clocks change and month ends", () => {
    const days = countDays([], { start: "2026-03-28", days: 5 }, "2026-03-28").map((d) => d.day);
    expect(days).toEqual(["2026-03-28", "2026-03-29", "2026-03-30", "2026-03-31", "2026-04-01"]);
  });
});

describe("isPartial", () => {
  it("marks partial when a reply hits the limit", () => {
    expect(isPartial(1000, 1000)).toBe(true);
    expect(isPartial(999, 1000)).toBe(false);
    expect(SEARCH_LIMIT).toBe(1000);
  });
});
