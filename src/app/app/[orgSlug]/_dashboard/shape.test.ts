import { describe, expect, it } from "vitest";
import type { ActionItem } from "@/core/action-centre";
import type { PmsDailyFigures } from "@/modules/pms/queries";
import type { FoodSafetyRow } from "@/modules/reporting/insights";
import {
  actionSummary,
  calendarMonth,
  categoryToday,
  checksDaily,
  checksPercent,
  coversByDay,
  eventsToday,
  foodSafetyPct,
  foodSafetyScore,
  pmsByDay,
  pmsToday,
  shiftCounts,
  weekWindow,
} from "./shape";

describe("weekWindow", () => {
  it("looks back six days to today, or ahead from today", () => {
    const back = weekWindow("2026-12-06", "back");
    expect(back).toHaveLength(7);
    expect(back[0]).toBe("2026-11-30");
    expect(back[6]).toBe("2026-12-06");
    const ahead = weekWindow("2026-12-06", "ahead");
    expect(ahead[0]).toBe("2026-12-06");
    expect(ahead[6]).toBe("2026-12-12");
  });

  it("keeps the dates consecutive across the clock changes", () => {
    expect(weekWindow("2026-10-25", "back")).toEqual([
      "2026-10-19",
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
      "2026-10-23",
      "2026-10-24",
      "2026-10-25",
    ]);
    expect(weekWindow("2027-03-26", "ahead")).toEqual([
      "2027-03-26",
      "2027-03-27",
      "2027-03-28",
      "2027-03-29",
      "2027-03-30",
      "2027-03-31",
      "2027-04-01",
    ]);
  });
});

const pms = (
  location_id: string,
  day: string,
  v: Partial<PmsDailyFigures> = {},
): PmsDailyFigures => ({
  location_id,
  day,
  arrivals_rooms: 0,
  arrivals_guests: 0,
  departures_rooms: 0,
  departures_guests: 0,
  departures_left_rooms: 0,
  inhouse_rooms: 0,
  inhouse_guests: 0,
  occupancy_pct: null,
  source: "practice",
  synced_at: "2026-12-06T06:00:00Z",
  ...v,
});

describe("pmsByDay and pmsToday", () => {
  const days = weekWindow("2026-12-06", "ahead");
  const rows = [
    pms("a", "2026-12-06", {
      inhouse_rooms: 30,
      arrivals_rooms: 10,
      departures_rooms: 4,
      occupancy_pct: 72.4,
    }),
    pms("b", "2026-12-06", {
      inhouse_rooms: 12,
      arrivals_rooms: 3,
      departures_rooms: 5,
      occupancy_pct: 60,
    }),
    pms("a", "2026-12-07", { inhouse_rooms: 28 }),
  ];

  it("sums properties per day and fills missing days with zeros", () => {
    const out = pmsByDay(rows, days);
    expect(out).toHaveLength(7);
    expect(out[0]).toEqual({ day: "2026-12-06", occupied: 42, arrivals: 13, departures: 9 });
    expect(out[1]).toEqual({ day: "2026-12-07", occupied: 28, arrivals: 0, departures: 0 });
    expect(out[6]).toEqual({ day: "2026-12-12", occupied: 0, arrivals: 0, departures: 0 });
  });

  it("shows occupancy for one property only", () => {
    expect(pmsToday([rows[0]], "2026-12-06", "one")).toEqual({
      arrivals: 10,
      departures: 4,
      pill: { kind: "occupancy", pct: 72 },
    });
    const all = pmsToday(rows, "2026-12-06", "all");
    expect(all).toEqual({ arrivals: 13, departures: 9, pill: { kind: "inHouse", rooms: 42 } });
    expect(all?.pill?.kind).not.toBe("occupancy");
  });

  it("leaves the pill out when occupancy is unknown, and is null with no figures today", () => {
    expect(pmsToday([pms("a", "2026-12-06")], "2026-12-06", "one")?.pill).toBeNull();
    expect(pmsToday([], "2026-12-06", "one")).toBeNull();
  });
});

describe("coversByDay", () => {
  it("keeps null for a day with no forecast and adds up known ones", () => {
    const out = coversByDay(
      [
        { day: "2026-12-06", covers: 80 },
        { day: "2026-12-06", covers: 60 },
        { day: "2026-12-07", covers: null },
        { day: "2026-12-08", covers: null },
        { day: "2026-12-08", covers: 20 },
      ],
      weekWindow("2026-12-06", "ahead"),
    );
    expect(out[0]).toEqual({ day: "2026-12-06", covers: 140 });
    expect(out[1]).toEqual({ day: "2026-12-07", covers: null });
    expect(out[2]).toEqual({ day: "2026-12-08", covers: 20 });
    expect(out[3]).toEqual({ day: "2026-12-09", covers: null });
  });
});

describe("eventsToday", () => {
  it("uses final numbers when set and finds the largest event", () => {
    expect(
      eventsToday([
        { event_type: "meeting", guests: 20, final_guests: null },
        { event_type: "wedding", guests: 80, final_guests: 96 },
      ]),
    ).toEqual({ count: 2, guests: 116, largest: { type: "wedding", guests: 96 } });
  });

  it("is empty with no events", () => {
    expect(eventsToday([])).toEqual({ count: 0, guests: 0, largest: null });
  });
});

describe("shiftCounts", () => {
  const now = "2026-12-06T12:00:00.000Z";
  const s = (id: string, m: string | null, from = "09", to = "17") => ({
    id,
    membership_id: m,
    starts_at: `2026-12-06T${from}:00:00.000Z`,
    ends_at: `2026-12-06T${to}:00:00.000Z`,
  });
  const shifts = [
    s("1", "m1"),
    s("2", "m2"),
    s("3", "m1", "18", "22"),
    s("4", null),
    s("5", "m3", "13", "20"),
  ];

  it("counts distinct people on the rota and on shift, and who is late", () => {
    const entries = [
      {
        id: "e1",
        shift_id: "1",
        membership_id: "m1",
        clock_in_at: "2026-12-06T08:58:00Z",
        clock_out_at: null,
      },
    ];
    expect(shiftCounts(shifts, entries, now, true)).toEqual({
      onShiftNow: 2,
      late: 1,
      onRotaToday: 3,
    });
  });

  it("has no late figure without time & attendance", () => {
    expect(shiftCounts(shifts, [], now, false)).toEqual({
      onShiftNow: 2,
      late: null,
      onRotaToday: 3,
    });
  });

  it("leaves people on leave out of 'on shift now'", () => {
    expect(shiftCounts(shifts, [], now, false, { onLeave: new Set(["m2"]) }).onShiftNow).toBe(1);
  });
});

describe("checks", () => {
  it("is null when nothing is due, and rounds the done share", () => {
    expect(checksPercent([])).toBeNull();
    const rows = [...Array(6).fill({ run_status: "completed" }), { run_status: null }];
    expect(checksPercent(rows)).toBe(86);
  });

  it("gives a per-day percentage, null on a day with nothing due", () => {
    expect(
      checksDaily([
        { date: "2026-12-05", due: 4, completed: 3 },
        { date: "2026-12-06", due: 0, completed: 0 },
      ]),
    ).toEqual([
      { day: "2026-12-05", pct: 75, onTime: false },
      { day: "2026-12-06", pct: null, onTime: false },
    ]);
    expect(checksDaily([{ date: "2026-12-05", due: 4, completed: 4, on_time: 2 }])[0]).toEqual({
      day: "2026-12-05",
      pct: 50,
      onTime: true,
    });
  });

  it("counts one category for today", () => {
    expect(
      categoryToday(
        [
          { category: "opening", run_status: "completed" },
          { category: "opening", run_status: "in_progress" },
          { category: "closing", run_status: "completed" },
        ],
        "opening",
      ),
    ).toEqual({ done: 1, due: 2, pct: 50 });
    expect(categoryToday([], "closing")).toEqual({ done: 0, due: 0, pct: null });
  });
});

const item = (v: Partial<ActionItem>): ActionItem => ({
  kind: "task_overdue",
  base_severity: 3,
  severity: 3,
  escalated: false,
  title: "Item",
  detail: "",
  due_at: null,
  link: "/tasks",
  ref_id: Math.random().toString(36),
  location_id: null,
  owner_id: null,
  owner_name: null,
  snoozed_until: null,
  snooze_note: null,
  ...v,
});

describe("actionSummary", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  const items = [
    item({ severity: 1, kind: "corrective_action", location_id: "a" }),
    item({ severity: 1, snoozed_until: "2026-12-07T09:00:00Z", location_id: "a" }),
    item({ severity: 2, kind: "leave_pending", location_id: "b" }),
    item({ severity: 3 }),
  ];

  it("splits snoozed items out of the open list and the urgent count", () => {
    const out = actionSummary(items, null, now);
    expect(out.open).toHaveLength(3);
    expect(out.snoozed).toHaveLength(1);
    expect(out.urgent).toBe(1);
    expect(out.byArea).toEqual({ food_safety: 1, rota: 1, work: 1, people: 0 });
  });

  it("keeps items with no property in every scope", () => {
    const out = actionSummary(items, ["a"], now);
    expect(out.open.map((i) => i.location_id)).toEqual(["a", null]);
    expect(out.byArea).toEqual({ food_safety: 1, rota: 0, work: 1, people: 0 });
  });
});

describe("calendarMonth", () => {
  const out = calendarMonth(
    "2026-12",
    [
      {
        id: "e1",
        title: "Wedding",
        startsAt: "2026-12-06T13:00:00Z",
        endsAt: "2026-12-06T23:00:00Z",
        space: "Garden Room",
        guests: 96,
      },
    ],
    [
      {
        id: "l1",
        name: "Jordan Kent",
        type: "Annual leave",
        startsOn: "2026-12-21",
        endsOn: "2026-12-23",
      },
    ],
  );

  it("starts on Monday 30/11, outside the month", () => {
    expect(out.weeks[0][0]).toEqual({ day: "2026-11-30", inMonth: false, count: 0 });
    expect(out.weeks.every((w) => w.length === 7)).toBe(true);
    expect(out.weeks.at(-1)?.at(-1)?.day).toBe("2027-01-03");
  });

  it("puts leave on every day it covers, and counts match the items", () => {
    expect(out.byDay["2026-12-21"]).toHaveLength(1);
    expect(out.byDay["2026-12-22"]).toHaveLength(1);
    expect(out.byDay["2026-12-23"]).toHaveLength(1);
    expect(out.byDay["2026-12-24"]).toBeUndefined();
    const cells = out.weeks.flat();
    for (const c of cells) expect(c.count).toBe(out.byDay[c.day]?.length ?? 0);
    expect(cells.find((c) => c.day === "2026-12-06")?.count).toBe(1);
  });

  it("keeps leave that starts before the month inside it only", () => {
    const m = calendarMonth(
      "2026-12",
      [],
      [{ id: "l2", name: "A", type: null, startsOn: "2026-11-28", endsOn: "2026-12-01" }],
    );
    expect(Object.keys(m.byDay)).toEqual(["2026-12-01"]);
  });
});

const fs = (v: Partial<FoodSafetyRow>): FoodSafetyRow => ({
  location_id: "a",
  name: "A",
  readings: 0,
  out_of_range: 0,
  equipment_days: 0,
  equipment_days_logged: 0,
  cleaning_due: 0,
  cleaning_done: 0,
  cleaning_late: 0,
  cleaning_missed: 0,
  deliveries: 0,
  deliveries_rejected: 0,
  deliveries_with_issue: 0,
  incidents: 0,
  incidents_open: 0,
  actions_opened: 0,
  actions_resolved: 0,
  actions_median_hours: null,
  ...v,
});

describe("foodSafetyScore", () => {
  it("adds temperatures and cleaning done on time over what was due", () => {
    const out = foodSafetyScore([
      fs({ equipment_days: 7, equipment_days_logged: 6, deliveries: 5, deliveries_rejected: 1 }),
      fs({ cleaning_due: 9, cleaning_done: 8, deliveries: 2, deliveries_with_issue: 1 }),
    ]);
    expect(out.pct).toBe(88);
    expect(out.temperatures).toEqual({ done: 6, due: 7, pct: 86 });
    expect(out.cleaning).toEqual({ done: 8, due: 9, pct: 89 });
    expect(out.deliveries).toEqual({ total: 7, problems: 2 });
  });

  it("is null when nothing was due", () => {
    expect(foodSafetyScore([fs({})]).pct).toBeNull();
    expect(foodSafetyScore([]).pct).toBeNull();
  });

  it("adds checks on time to both sides", () => {
    const out = foodSafetyScore([fs({ equipment_days: 7, equipment_days_logged: 6 })], {
      due: 3,
      onTime: 1,
    });
    expect(out.pct).toBe(70);
  });
});

describe("foodSafetyPct", () => {
  const parts = {
    temperatures: { done: 6, due: 7, pct: 86 },
    cleaning: { done: 8, due: 9, pct: 89 },
  };

  it("matches the score's own figure, with or without checks", () => {
    expect(foodSafetyPct(parts)).toBe(88);
    expect(foodSafetyPct(parts, { due: 4, onTime: 2 })).toBe(80);
    expect(foodSafetyPct(parts, null)).toBe(88);
  });

  it("is null when nothing was due", () => {
    const none = { done: 0, due: 0, pct: null };
    expect(foodSafetyPct({ temperatures: none, cleaning: none })).toBeNull();
  });
});
