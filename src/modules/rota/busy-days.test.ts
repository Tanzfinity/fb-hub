import { describe, expect, it } from "vitest";

import { busyDays } from "./busy-days";

const days = [
  "2026-12-14",
  "2026-12-15",
  "2026-12-16",
  "2026-12-17",
  "2026-12-18",
  "2026-12-19",
  "2026-12-20",
];
const meals = (dinners: (number | null)[]) =>
  Object.fromEntries(days.map((d, i) => [d, { breakfast: null, lunch: null, dinner: dinners[i] }]));
const party = { name: "Christmas party", guests: 40, time: "19:00" };
const depts = [
  { id: "foh", name: "Front of house" },
  { id: "kit", name: "Kitchen" },
];
// London 18:00–23:00 in December is the same in UTC.
const evening = (dept: string, person: string, day: string) => ({
  membershipId: person,
  departmentId: dept,
  startsAt: `${day}T17:00:00Z`,
  endsAt: `${day}T23:00:00Z`,
});

describe("busyDays", () => {
  it("lists a day with a confirmed event", () => {
    const out = busyDays({
      days,
      guests: meals([80, 82, 80, 81, 80, 82, 80]),
      events: { "2026-12-16": [party] },
      shifts: [],
      departments: depts,
    });
    // Dinners are named only on a day that is busy by its dinners (FINAL-rota wording).
    expect(out?.days).toEqual([{ date: "2026-12-16", dinners: null, events: [party] }]);
  });

  it("lists a day whose dinners are at least 25% above the week's average", () => {
    const out = busyDays({
      days,
      guests: meals([80, 82, 120, 95, 140, 160, 100]),
      events: {},
      shifts: [],
      departments: depts,
    });
    // Average 111: 140 and 160 are at least 138.75; 120 is not.
    expect(out?.days.map((d) => d.date)).toEqual(["2026-12-18", "2026-12-19"]);
  });

  it("returns null when no day is busy, so the note is hidden", () => {
    expect(
      busyDays({
        days,
        guests: meals([80, 82, 80, 81, 80, 82, 80]),
        events: {},
        shifts: [],
        departments: depts,
      }),
    ).toBeNull();
  });

  it("never invents a busy day when no dinners are known", () => {
    expect(
      busyDays({
        days,
        guests: meals([null, null, null, null, null, null, null]),
        events: {},
        shifts: [],
        departments: depts,
      }),
    ).toBeNull();
  });

  it("names the department with the fewest people on the busiest evening", () => {
    const out = busyDays({
      days,
      guests: meals([80, 82, 120, 95, 140, 160, 100]),
      events: {},
      shifts: [
        evening("foh", "a", "2026-12-19"),
        evening("foh", "b", "2026-12-19"),
        evening("kit", "c", "2026-12-19"),
        evening("kit", "d", "2026-12-19"),
        evening("kit", "e", "2026-12-19"),
        // A lunch shift is not the evening.
        {
          membershipId: "f",
          departmentId: "foh",
          startsAt: "2026-12-19T10:00:00Z",
          endsAt: "2026-12-19T15:00:00Z",
        },
      ],
      departments: depts,
    });
    expect(out?.staffing).toEqual({ date: "2026-12-19", department: "Front of house", people: 2 });
  });

  it("leaves the staffing line out when nobody is planned that evening", () => {
    const out = busyDays({
      days,
      guests: meals([80, 82, 120, 95, 140, 160, 100]),
      events: {},
      shifts: [],
      departments: depts,
    });
    expect(out?.staffing).toBeNull();
  });

  it("keeps at most the 3 busiest days, in date order, and names the busiest", () => {
    const out = busyDays({
      days,
      guests: meals([80, 80, 80, 80, 80, 80, 80]),
      events: {
        "2026-12-14": [{ name: "A", guests: 10, time: "19:00" }],
        "2026-12-15": [{ name: "B", guests: 50, time: "19:00" }],
        "2026-12-16": [{ name: "C", guests: 20, time: "19:00" }],
        "2026-12-17": [{ name: "D", guests: 5, time: "19:00" }],
        "2026-12-18": [{ name: "E", guests: 40, time: "19:00" }],
      },
      shifts: [],
      departments: depts,
    });
    expect(out?.days.map((d) => d.date)).toEqual(["2026-12-15", "2026-12-16", "2026-12-18"]);
    expect(out?.busiest).toBe("2026-12-15");
  });
});
