import { describe, expect, it } from "vitest";

import { eventsByDay, mealGuests, weekDinners } from "./guests";

const forecast = { breakfast_covers: 20, lunch_covers: 45, dinner_covers: 80 };

describe("mealGuests", () => {
  it("takes breakfast from the hotel's in-house guests of the night before when there are any", () => {
    expect(mealGuests(31, forecast)).toEqual({ breakfast: 31, lunch: 45, dinner: 80 });
  });

  it("uses the manager's breakfast entry when there are no hotel figures", () => {
    expect(mealGuests(null, forecast).breakfast).toBe(20);
    expect(mealGuests(undefined, forecast).breakfast).toBe(20);
  });

  it("gives null (No data) when nothing is known", () => {
    expect(mealGuests(null, undefined)).toEqual({ breakfast: null, lunch: null, dinner: null });
  });

  it("never takes lunch or dinner from the hotel system", () => {
    expect(mealGuests(50, undefined)).toEqual({ breakfast: 50, lunch: null, dinner: null });
  });

  it("keeps a real zero", () => {
    expect(mealGuests(0, { breakfast_covers: 9, lunch_covers: 0, dinner_covers: null })).toEqual({
      breakfast: 0,
      lunch: 0,
      dinner: null,
    });
  });
});

describe("eventsByDay", () => {
  const days = ["2026-12-14", "2026-12-15", "2026-12-16"];
  const ev = (over: Partial<Parameters<typeof eventsByDay>[0][number]>) => ({
    title: "Christmas party",
    status: "confirmed",
    starts_at: "2026-12-16T19:00:00Z",
    guests: 40,
    final_guests: null,
    ...over,
  });

  it("lists a confirmed event on its London day with its guests and start time", () => {
    expect(eventsByDay([ev({})], days)).toEqual({
      "2026-12-16": [{ name: "Christmas party", guests: 40, time: "19:00" }],
    });
  });

  it("uses the final numbers when they are set, and London summer time", () => {
    const out = eventsByDay(
      [ev({ starts_at: "2026-06-16T17:30:00Z", final_guests: 38 })],
      ["2026-06-16"],
    );
    expect(out["2026-06-16"]).toEqual([{ name: "Christmas party", guests: 38, time: "18:30" }]);
  });

  it("leaves out enquiries, provisional and cancelled events, and days outside the week", () => {
    expect(
      eventsByDay(
        [
          ev({ status: "enquiry" }),
          ev({ status: "provisional" }),
          ev({ status: "cancelled" }),
          ev({ starts_at: "2026-12-20T19:00:00Z" }),
        ],
        days,
      ),
    ).toEqual({});
  });

  it("keeps completed events and sorts a day's events by time", () => {
    const out = eventsByDay(
      [
        ev({ title: "Late", starts_at: "2026-12-14T20:00:00Z" }),
        ev({ title: "Early", status: "completed", starts_at: "2026-12-14T12:00:00Z" }),
      ],
      days,
    );
    expect(out["2026-12-14"]?.map((e) => e.name)).toEqual(["Early", "Late"]);
  });
});

describe("weekDinners", () => {
  it("adds up the known dinners", () => {
    expect(
      weekDinners([
        { breakfast: 1, lunch: 2, dinner: 80 },
        { breakfast: null, lunch: null, dinner: 82 },
        { breakfast: null, lunch: null, dinner: null },
      ]),
    ).toBe(162);
  });

  it("is null when no dinner is known (never 0 by invention)", () => {
    expect(weekDinners([{ breakfast: 3, lunch: null, dinner: null }])).toBeNull();
  });
});
