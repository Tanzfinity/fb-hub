import { describe, expect, it } from "vitest";
import { hoursByDepartment, salesOn, weekOf } from "./week";

const MON = "2026-12-28";
const day = (i: number) => (i < 4 ? `2026-12-${28 + i}` : `2027-01-0${i - 3}`);
const seven = <T>(f: (d: string, i: number) => T) =>
  Array.from({ length: 7 }, (_, i) => f(day(i), i));

describe("the week ahead", () => {
  const cost = seven((d, i) => ({ day: d, pence: i === 3 ? 200_000 : 100_000, uncosted: 0 }));

  it("adds the days, and spreads the weekly budget equally over them", () => {
    const w = weekOf({
      monday: MON,
      rooms: seven((d) => ({ day: d, rooms: 10 })),
      covers: seven((d) => ({ day: d, covers: 50, pence: 400_000 })),
      cost,
      budgetPence: 700_000,
      events: [{ day: day(3), title: "New Year dinner" }],
    });
    expect(w.days.map((d) => d.day)).toEqual(seven((d) => d));
    expect(w.days[0]).toMatchObject({
      rooms: 10,
      covers: 50,
      sales: 400_000,
      cost: 100_000,
      off: 0,
    });
    expect(w.days[3]).toMatchObject({ cost: 200_000, off: 100_000, events: ["New Year dinner"] });
    expect(w.total).toEqual({
      rooms: 70,
      covers: 350,
      sales: 2_800_000,
      cost: 800_000,
      off: 100_000,
    });
    expect(w.shareBp).toBe(2857);
    expect(w.budgetShareBp).toBe(2500);
    expect(w.over.map((d) => d.day)).toEqual([day(3)]);
  });

  it("a total with a day missing is not known, and nothing recorded is not £0", () => {
    const w = weekOf({
      monday: MON,
      rooms: [{ day: MON, rooms: 10 }],
      covers: [{ day: MON, covers: 50, pence: null }],
      cost: [cost[0]],
      budgetPence: null,
      events: [],
    });
    expect(w.days[1]).toMatchObject({ rooms: null, covers: null, sales: null, cost: 0, off: null });
    expect(w.total).toEqual({ rooms: null, covers: null, sales: null, cost: 100_000, off: null });
    expect(w.shareBp).toBeNull();
  });

  it("shifts without a pay rate: over budget is still over, under budget is not known", () => {
    const at = (budgetPence: number) =>
      weekOf({
        monday: MON,
        rooms: null,
        covers: null,
        cost: cost.map((c, i) => ({ ...c, uncosted: i === 0 ? 2 : 0 })),
        budgetPence,
        events: [],
      });
    expect(at(700_000).total.off).toBe(100_000);
    expect(at(1_400_000).total.off).toBeNull();
    expect(at(1_400_000).days[0].off).toBeNull();
    expect(at(1_400_000).days[1].off).toBe(-100_000);
    expect(at(700_000).uncosted).toBe(2);
    expect(at(700_000).shareBp).toBeNull();
  });

  it("days of which no shift has a pay rate don't cost £0", () => {
    const w = weekOf({
      monday: MON,
      rooms: null,
      covers: null,
      cost: cost.map((c, i) => (i < 2 ? { ...c, pence: 0, uncosted: 3 } : c)),
      budgetPence: 100_000,
      events: [],
    });
    expect(w.days[0].cost).toBeNull();
    expect(w.total).toMatchObject({ cost: 600_000, off: 500_000 });
    const none = weekOf({
      monday: MON,
      rooms: null,
      covers: null,
      cost: cost.map((c) => ({ ...c, pence: 0, uncosted: 1 })),
      budgetPence: 5,
      events: [],
    });
    expect(none.total).toMatchObject({ cost: null, off: null });
  });

  it("cost that can't be seen stays unknown", () => {
    const w = weekOf({
      monday: MON,
      rooms: null,
      covers: null,
      cost: null,
      budgetPence: 7,
      events: [],
    });
    expect(w.total.cost).toBeNull();
    expect(w.total.off).toBeNull();
  });
});

describe("yesterday", () => {
  const place = {
    missing: [] as { day: string; sales: string[] }[],
    closed: [] as string[],
    streams: [
      {
        line: "sales_rooms",
        days: [
          { day: "2026-12-26", pence: 500 },
          { day: "2026-12-19", pence: 400 },
        ],
      },
      {
        line: "sales_food_drink",
        days: [
          { day: "2026-12-26", pence: 300 },
          { day: "2026-12-19", pence: 100 },
        ],
      },
    ],
  };
  it("sales, and those of the same weekday before", () => {
    expect(salesOn(place, "2026-12-26")).toEqual({
      byDay: true,
      total: 800,
      before: 500,
      streams: [
        { line: "sales_rooms", pence: 500 },
        { line: "sales_food_drink", pence: 300 },
      ],
    });
  });
  it("a day that has not arrived is unknown, not £0; a day closed is £0", () => {
    const missing = { ...place, missing: [{ day: "2026-12-26", sales: ["sales_rooms"] }] };
    expect(salesOn(missing, "2026-12-26").total).toBeNull();
    expect(salesOn({ ...place, closed: ["2026-12-25"] }, "2026-12-25").total).toBe(0);
    expect(salesOn(place, "2026-12-25").total).toBeNull();
  });
  it("one type of sales that two systems send: the day is unknown, not the rest of it", () => {
    const unsure = { line: "sales_events", pence: null, days: [] };
    const both = { ...place, streams: [...place.streams, unsure] };
    expect(salesOn(both, "2026-12-26")).toMatchObject({ total: null, before: null });
  });
  it("sales typed by the month have no days, which is not late", () => {
    expect(salesOn({ missing: [], closed: [], streams: [] }, "2026-12-26").byDay).toBe(false);
  });
  it("hours by department beside the rota, largest difference first, nobody on the clock left out", () => {
    const at = (h: number) => `2026-12-26T${String(h).padStart(2, "0")}:00:00Z`;
    const got = hoursByDepartment({
      day: "2026-12-26",
      shifts: [
        {
          id: "a",
          department_id: "k",
          starts_at: at(8),
          ends_at: at(16),
          break_minutes: 0,
          membership_id: "m",
        },
        {
          id: "b",
          department_id: "f",
          starts_at: at(8),
          ends_at: at(12),
          break_minutes: 0,
          membership_id: null,
        },
      ],
      worked: [
        { department_id: "k", minutes: 660 },
        { department_id: null, minutes: 60 },
      ],
      names: new Map([
        ["k", "Kitchen"],
        ["f", "Front of house"],
      ]),
    });
    expect(got.rows).toEqual([
      { id: "f", name: "Front of house", worked: 0, planned: 240, off: -240 },
      { id: "k", name: "Kitchen", worked: 660, planned: 480, off: 180 },
      { id: null, name: null, worked: 60, planned: 0, off: 60 },
    ]);
    expect(got.total).toEqual({ worked: 720, planned: 720, off: 0 });
  });
});
