import { describe, expect, it } from "vitest";
import { centralBudget, pictureOf, siteProfit, trendOf, wholePicture } from "./month-picture";
import type { SoFar, SoFarPlace } from "./month-so-far";
import { groupOf } from "./overview";
import { unenteredRows } from "./profit-loss";
import type { FinRow } from "./statement";

const DEC = "2026-12-01";
const row = (line: string, amountPence: number | null, over: Partial<FinRow> = {}): FinRow =>
  ({
    locationId: "house",
    month: DEC,
    area: "shared",
    line,
    amountPence,
    status: "ok",
    source: "bills",
    ...over,
  }) as FinRow;
const at = (id: string | null, pence: number, over: Partial<SoFarPlace> = {}): SoFarPlace => ({
  locationId: id,
  lastDay: "2026-12-10",
  missing: [],
  closed: [],
  streams:
    id === null
      ? []
      : [
          {
            line: "sales_rooms",
            pence,
            days: [{ day: "2026-12-10", pence }],
            weekday: null,
          },
        ],
  wages: [],
  ...over,
});
const far = (...places: SoFarPlace[]): SoFar => ({ month: DEC, overTo: "2026-12-10", places });
const base = { seesPay: true, month: DEC };
const e = (v: Parameters<typeof groupOf>[0]) => groupOf(v, "ebitda").pence;

const takings = (id: string) =>
  row("sales_rooms", 1, { locationId: id, area: "rooms", source: "takings" });
const planned = (id: string | null, sales: number, rent: number) => [
  row("sales_rooms", sales, { locationId: id, area: "rooms", source: "budget" }),
  row("rent", rent, { locationId: id, source: "budget" }),
];

describe("one place", () => {
  it("a month that is not over is what it is expected to end at, beside what happened so far", () => {
    const p = pictureOf({
      ...base,
      place: "house",
      rows: [takings("house"), row("rent", 100_000)],
      plan: planned("house", 310_000, 100_000),
      soFar: far(at("house", 120_000)),
    });
    expect([e(p.now), e(p.plan!)]).toEqual([230_000, 210_000]);
    expect(groupOf(p.soFar, "sales").pence).toBe(120_000);
    expect(p.kind).toBe("expected");
  });

  it("a month that is over is itself, and an open month without a budget is only so far", () => {
    const rows = [row("sales_rooms", 300_000, { area: "rooms" }), row("rent", 100_000)];
    const over = pictureOf({ ...base, place: "house", rows, plan: null, soFar: null });
    expect([over.kind, e(over.now), over.plan]).toEqual(["actual", 200_000, null]);
    const none = pictureOf({
      ...base,
      place: "house",
      rows: [takings("house")],
      plan: null,
      soFar: far(at("house", 5)),
    });
    expect([none.kind, e(none.now)]).toEqual(["so_far", 5]);
  });
});

describe("the whole business", () => {
  const rows = [
    takings("house"),
    takings("boat"),
    // the house paid more rent than planned, and the bill of the boat is not in yet
    row("rent", 130_000),
    row("admin", 20_000, { locationId: null, source: "regular" }),
  ];
  const plans = new Map([
    ["house", planned("house", 310_000, 100_000)],
    ["boat", planned("boat", 310_000, 100_000)],
  ]);
  const whole = [
    row("sales_rooms", 620_000, { locationId: null, area: "rooms", source: "budget" }),
    row("rent", 200_000, { locationId: null, source: "budget" }),
    row("admin", 20_000, { locationId: null, source: "budget" }),
  ];
  const soFar = far(at("house", 100_000), at("boat", 100_000), at(null, 0));

  it("is the sum of its properties and what the business itself pays", () => {
    const b = wholePicture({ ...base, rows, plan: whole, plans, soFar });
    expect(b.places.map((p) => [p.id, e(p.picture.now), e(p.picture.plan!)])).toEqual([
      ["house", 180_000, 210_000],
      ["boat", 210_000, 210_000],
    ]);
    expect(e(b.central!.now)).toBe(-20_000);
    expect(e(b.central!.plan!)).toBe(-20_000);
    // a missing bill of one property never hides that another paid more
    expect([e(b.whole.now), e(b.whole.plan!)]).toEqual([370_000, 400_000]);
  });

  it("a business budget that is not its properties and a rest is compared as a whole only", () => {
    const less = whole.map((r) => (r.line === "rent" ? { ...r, amountPence: 150_000 } : r));
    expect(centralBudget(less, [...plans.values()])).toBeNull();
    const b = wholePicture({ ...base, rows, plan: less, plans, soFar });
    expect(b.central!.plan).toBeNull();
    expect(e(b.whole.plan!)).toBe(450_000);
    expect(b.whole.kind).toBe("expected");
  });

  it("a property without a budget leaves the business compared, and is not", () => {
    const some = new Map([...plans].filter(([id]) => id === "house"));
    const b = wholePicture({
      ...base,
      rows,
      plan: whole,
      plans: new Map([...some, ["boat", null]]),
      soFar,
    });
    expect(b.places[1].picture.plan).toBeNull();
    expect(e(b.whole.plan!)).toBe(400_000);
  });

  it("properties without the whole business: their sum only, and no central costs", () => {
    const b = wholePicture({
      ...base,
      rows: rows.filter((r) => r.locationId),
      plan: undefined,
      plans,
      soFar,
    });
    expect(b.central).toBeNull();
    expect([e(b.whole.now), e(b.whole.plan!)]).toEqual([390_000, 420_000]);
    const one = wholePicture({
      ...base,
      rows: rows.filter((r) => r.locationId),
      plan: undefined,
      plans: new Map([
        ["house", plans.get("house")!],
        ["boat", null],
      ]),
      soFar,
    });
    expect(one.whole.plan).toBeNull();
  });

  it("hidden wages in one property hide the profit of the business", () => {
    const hidden = row("wages", null, { area: "all", status: "hidden", source: "not_released" });
    const b = wholePicture({
      ...base,
      seesPay: false,
      rows: [...rows, hidden],
      plan: whole,
      plans,
      soFar,
    });
    expect(groupOf(b.whole.now, "ebitda").word).toBe("hidden");
    expect(e(b.places[1].picture.now)).toBe(210_000);
  });

  it("the profit that a manager controls leaves out what the business chose", () => {
    const { places } = wholePicture({ ...base, rows, plan: whole, plans, soFar });
    expect(siteProfit(places[0].picture.now, ["property"])).toBe(310_000);
    expect(siteProfit(places[0].picture.now, [])).toBe(180_000);
  });

  it("a cost that nobody entered leaves the manager's profit open, unless its group is left out", () => {
    const over = pictureOf({
      ...base,
      place: "house",
      soFar: null,
      plan: null,
      rows: [
        ...rows.filter((r) => r.locationId === "house"),
        ...unenteredRows([
          { location_id: "house", anywhere: false, month: DEC, line: "insurance", area: "shared" },
        ]),
      ],
    });
    expect(siteProfit(over.now, ["property"])).not.toBeNull();
    expect(siteProfit(over.now, [])).toBeNull();
  });
});

it("the trend has every month, with a gap where nothing is known", () => {
  const months = ["2026-10-01", "2026-11-01", DEC];
  const t = trendOf({
    months,
    rows: [row("sales_rooms", 50, { month: "2026-10-01", area: "rooms" })],
    plans: new Map([["2026-11-01", planned("house", 70, 20)]]),
    place: "house",
    seesPay: true,
    of: "ebitda",
    last: { now: 9, plan: 8 },
  });
  expect(t).toEqual([
    { month: "2026-10-01", now: 50, plan: null, why: null },
    { month: "2026-11-01", now: null, plan: 50, why: "missing" },
    { month: DEC, now: 9, plan: 8, why: null },
  ]);
});
