import { describe, expect, it } from "vitest";
import { bookingTimes, received, roomsForDay } from "./enquiries";

const room = (name: string, seated: number | null, standing: number | null = null) => ({
  id: name,
  name,
  capacity_seated: seated,
  capacity_standing: standing,
  archived_at: null as string | null,
});
const orchard = room("Orchard Suite", 90, 120);
const harbour = room("Harbour Room", 80);
const snug = room("Snug", 20);
const rooms = [orchard, harbour, snug];
const day = "2027-03-20";
const event = (space_id: string | null, status: string, hold_until: string | null = null) => ({
  space_id,
  status,
  hold_until,
  starts_at: `${day}T18:00:00Z`,
  ends_at: "2027-03-21T01:00:00Z",
});
const names = (r: ReturnType<typeof roomsForDay>) => r.free.map((f) => f.name);

describe("roomsForDay", () => {
  it("says so when no room is set up", () => {
    expect(roomsForDay([], [], day, 10).state).toBe("none_set_up");
    expect(roomsForDay([{ ...snug, archived_at: "2026-01-01" }], [], day, 10).state).toBe(
      "none_set_up",
    );
  });

  it("lists the free rooms that are big enough, sitting or standing", () => {
    expect(roomsForDay(rooms, [], day, 10)).toMatchObject({ state: "all", total: 3 });
    const some = roomsForDay(rooms, [], day, 100);
    expect(some.state).toBe("some");
    // 100 people only fit standing, and the room says so
    expect(some.free).toEqual([{ name: "Orchard Suite", holds: 120, standing: true }]);
    expect(roomsForDay(rooms, [], day, 85).free).toEqual([
      { name: "Orchard Suite", holds: 90, standing: false },
    ]);
  });

  it("offers a room with no size given, because nobody can say that it is too small", () => {
    expect(names(roomsForDay([room("Garden", null)], [], day, 500))).toEqual(["Garden"]);
  });

  it("counts a confirmed or held booking on that day, and not an enquiry or another day", () => {
    expect(names(roomsForDay(rooms, [event("Orchard Suite", "confirmed")], day, 70))).toEqual([
      "Harbour Room",
    ]);
    expect(names(roomsForDay(rooms, [event("Orchard Suite", "enquiry")], day, 100))).toEqual([
      "Orchard Suite",
    ]);
    // a party that ends at 01:00 does not take the room the next day
    const next = roomsForDay(rooms, [event("Orchard Suite", "confirmed")], "2027-03-21", 100);
    expect(names(next)).toEqual(["Orchard Suite"]);
  });

  it("names the hold when a held room is the only one big enough", () => {
    const r = roomsForDay(rooms, [event("Orchard Suite", "provisional", "2027-03-10")], day, 95);
    expect(r).toMatchObject({
      state: "too_small",
      free: [],
      held: { name: "Orchard Suite", until: "2027-03-10" },
    });
  });

  it("tells a full day apart from rooms that are too small", () => {
    const full = rooms.map((x) => event(x.id, "confirmed"));
    expect(roomsForDay(rooms, full, day, 10)).toMatchObject({ state: "taken", held: null });
    expect(roomsForDay(rooms, [], day, 500).state).toBe("too_small");
  });
});

describe("received", () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  it.each([
    ["2026-12-25T11:30:00Z", { late: false, unit: "now", n: 0 }],
    ["2026-12-25T10:00:00Z", { late: false, unit: "hours", n: 2 }],
    ["2026-12-24T12:01:00Z", { late: false, unit: "hours", n: 23 }],
    ["2026-12-24T10:00:00Z", { late: true, unit: "hours", n: 26 }],
    ["2026-12-21T12:00:00Z", { late: true, unit: "days", n: 4 }],
  ])("%s", (at, expected) => {
    expect(received(at, now)).toEqual(expected);
  });
});

describe("bookingTimes", () => {
  it("starts at the time asked for, or noon, and lasts five hours", () => {
    expect(bookingTimes("2027-03-20", "19:00:00")).toEqual({
      starts_at: "2027-03-20T19:00:00.000Z",
      ends_at: "2027-03-21T00:00:00.000Z",
    });
    // British Summer Time
    expect(bookingTimes("2027-07-02", null).starts_at).toBe("2027-07-02T11:00:00.000Z");
  });
});
