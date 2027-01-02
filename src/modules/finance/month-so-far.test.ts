import { describe, expect, it } from "vitest";
import {
  budgetSoFar,
  expectedMonth,
  hoursAndRate,
  soFarSchema,
  type SoFar,
  type SoFarPlace,
} from "./month-so-far";
import { groupOf } from "./overview";
import { buildView } from "./profit-loss";
import type { FinRow } from "./statement";

const DEC = "2026-12-01";
const row = (line: string, amountPence: number | null, over: Partial<FinRow> = {}): FinRow =>
  ({
    locationId: "house",
    month: DEC,
    area: "shared",
    line,
    amountPence,
    status: amountPence === null ? "missing" : "ok",
    source: "bills",
    ...over,
  }) as FinRow;
const plan = (line: string, amountPence: number, over: Partial<FinRow> = {}) =>
  row(line, amountPence, { source: "budget", ...over });
const place = (over: Partial<SoFarPlace> = {}): SoFarPlace => ({
  locationId: "house",
  lastDay: "2026-12-10",
  missing: [],
  closed: [],
  streams: [],
  wages: [],
  ...over,
});
const soFar = (places: SoFarPlace[], overTo = "2026-12-10"): SoFar => ({
  month: DEC,
  overTo,
  places,
});
const till = (pence: number, over: Partial<SoFarPlace["streams"][number]> = {}) => ({
  line: "sales_rooms" as const,
  pence,
  days: [{ day: "2026-12-10", pence }],
  weekday: null,
  ...over,
});
const pay = (pence: number | null, line = "wages") => ({
  area: "rooms" as const,
  line: line as "wages",
  pence,
  status: pence === null ? ("missing" as const) : ("estimate" as const),
  source: "clock",
});
const view = (rows: FinRow[], place: string | null = "house") =>
  buildView(rows, { place, seesPay: true, inUse: () => ["house"], open: true });
const sum = (rows: FinRow[], line: string) =>
  rows.filter((r) => r.line === line).reduce((n, r) => n + (r.amountPence ?? NaN), 0);

describe("the budget so far", () => {
  it("equal days without a usual week, and says so", () => {
    expect(budgetSoFar(310_000, "sales_rooms", DEC, [place({ streams: [till(1)] })])).toEqual({
      soFar: 100_000,
      left: 210_000,
      by: "days",
    });
  });

  it("the business's own week: a Saturday that sells three times as much counts three times", () => {
    // 1 to 5 December 2026 is Tuesday to Saturday: four days at 1 and one at 3 of 26 + 4 x 3 + 4 x 0
    const weekday = [100, 100, 100, 100, 100, 300, 0];
    const at = [place({ lastDay: "2026-12-05", streams: [till(1, { weekday })] })];
    const weekdays = 31 - 4 - 4;
    const all = weekdays * 100 + 4 * 300;
    const share = budgetSoFar(all * 7, "sales_rooms", DEC, at);
    expect(share).toEqual({ soFar: 700 * 7, left: (all - 700) * 7, by: "weekdays" });
  });

  it("the first and the last day, February, leap years and the change to summer time", () => {
    const upTo = (month: string, lastDay: string) =>
      budgetSoFar(100_000, "sales_rooms", month, [place({ lastDay, streams: [till(1)] })]);
    expect(upTo(DEC, "2026-11-30")).toMatchObject({ soFar: 0, left: 100_000 });
    expect(upTo(DEC, "2026-12-01").soFar).toBe(Math.round(100_000 / 31));
    expect(upTo(DEC, "2026-12-31")).toMatchObject({ soFar: 100_000, left: 0 });
    expect(upTo("2027-02-01", "2027-02-14").soFar).toBe(50_000);
    expect(upTo("2028-02-01", "2028-02-29").left).toBe(0);
    // the clocks change on 28/03/2027: a day is a day
    expect(upTo("2027-03-01", "2027-03-28").soFar).toBe(Math.round((100_000 * 28) / 31));
    expect(upTo("2027-10-01", "2027-10-31").left).toBe(0);
  });

  it("closed days have no part of it, and days without sales stay at budget for sales only", () => {
    const at = place({
      lastDay: "2026-12-10",
      closed: ["2026-12-25"],
      missing: [{ day: "2026-12-04", sales: ["sales_rooms"] }],
      streams: [till(1)],
    });
    expect(budgetSoFar(30_000, "sales_rooms", DEC, [at]).soFar).toBe(9_000);
    expect(budgetSoFar(30_000, "sales_food_drink", DEC, [at]).soFar).toBe(10_000);
    expect(budgetSoFar(30_000, "wages", DEC, [at]).soFar).toBe(10_000);
  });

  it("two properties count by what each usually sells, up to its own last day", () => {
    const week = (n: number) => Array.from({ length: 7 }, () => n);
    const big = place({ lastDay: "2026-12-31", streams: [till(1, { weekday: week(300) })] });
    const small = place({
      locationId: "boat",
      lastDay: "2026-11-30",
      streams: [till(1, { weekday: week(100) })],
    });
    expect(budgetSoFar(40_000, "sales_rooms", DEC, [big, small]).soFar).toBe(30_000);
  });
});

describe("what a month is expected to end at", () => {
  it("V7: the differences so far are the difference at the end", () => {
    // Budget £65,300. So far: sales 7,400 above, wages 7,310 over, stock 2,100 over, shared 790 over, department costs 400 over.
    const budget = [
      plan("sales_rooms", 31_000_000, { area: "rooms" }),
      plan("wages", 11_780_000, { area: "rooms" }),
      plan("stock_food", 6_200_000, { area: "food_drink" }),
      plan("laundry", 1_000_000, { area: "rooms" }),
      plan("energy", 1_490_000),
      plan("rent", 4_000_000),
    ];
    const days = 26 / 31;
    const actual = [
      row("sales_rooms", 1, { area: "rooms", source: "takings" }),
      row("wages", 2, { area: "rooms", status: "estimate", source: "clock" }),
      row("stock_food", 6_200_000 * days + 210_000, { area: "food_drink" }),
      row("laundry", 1_040_000, { area: "rooms" }),
      row("energy", 1_569_000),
      row("rent", 4_000_000, { source: "regular" }),
    ];
    const at = place({
      lastDay: "2026-12-26",
      streams: [till(26_000_000 + 740_000)],
      wages: [pay(11_780_000 * days + 731_000)],
    });
    const e = expectedMonth(actual, budget, soFar([at], "2026-12-26"));
    const [now, then] = [view(e.expected), view(budget)];
    expect(groupOf(then, "ebitda").pence).toBe(6_530_000);
    expect(groupOf(now, "ebitda").pence).toBe(6_210_000);
    for (const [key, off] of [
      ["sales", 740_000],
      ["wages", 731_000],
      ["stock", 210_000],
      ["shared", 79_000],
      ["direct", 40_000],
      ["property", 0],
    ] as const)
      expect(groupOf(now, key).pence! - groupOf(then, key).pence!, key).toBe(off);
    expect(groupOf(view(e.soFar), "sales").pence).toBe(26_740_000);
    expect(e.atBudget).toEqual([]);
  });

  it("V9: a bill is never counted beside its budget, also on the last day", () => {
    const at = (lastDay: string) => soFar([place({ lastDay })], lastDay);
    const budget = [plan("energy", 100_000)];
    const of = (actual: FinRow[], lastDay = "2026-12-31") =>
      sum(expectedMonth(actual, budget, at(lastDay)).expected, "energy");
    expect(of([row("energy", 110_000)])).toBe(110_000);
    expect(of([row("energy", 110_000)], "2026-12-02")).toBe(110_000);
    // a first small bill does not mean that the rest will not come
    expect(of([row("energy", 20_000)], "2026-12-02")).toBe(100_000);
    // a cost that is the same every month is known
    expect(of([row("energy", 90_000, { source: "regular" })], "2026-12-02")).toBe(90_000);
    // also while nobody has said which company pays it
    expect(of([row("energy", 90_000, { source: "regular_no_company" })], "2026-12-02")).toBe(
      90_000,
    );
    // somebody said that nothing was spent
    expect(of([row("energy", 0, { source: "nothing_spent" })], "2026-12-02")).toBe(0);
  });

  it("a cost that nobody entered counts at its budget and is named; without a budget it stays missing", () => {
    const e = expectedMonth(
      [
        row("energy", null, { source: "not_entered" }),
        row("rent", null, { status: "not_entered", source: "budgeted" }),
        row("insurance", null, { source: "not_entered" }),
      ],
      [plan("energy", 100_000), plan("rent", 50_000)],
      soFar([place()]),
    );
    expect(sum(e.expected, "energy")).toBe(100_000);
    expect(sum(e.expected, "rent")).toBe(50_000);
    expect(e.expected.find((r) => r.line === "insurance")!.status).toBe("missing");
    expect(e.atBudget).toEqual(["energy", "rent"]);
    expect(groupOf(view(e.expected), "ebitda").pence).toBeNull();
  });

  it("sales that did not arrive are never £0 and never the budget", () => {
    const budget = [plan("sales_rooms", 3_100_000, { area: "rooms" })];
    const actual = [row("sales_rooms", null, { area: "rooms", source: "takings" })];
    const late = place({ lastDay: "2026-11-30", streams: [till(0, { days: [] })] });
    const e = expectedMonth(actual, budget, soFar([late]));
    expect(groupOf(view(e.expected), "sales").pence).toBeNull();
    // on the first day of the month nothing can have arrived yet
    const first = expectedMonth(actual, budget, soFar([late], "2026-11-30"));
    expect(groupOf(view(first.expected), "sales").pence).toBe(3_100_000);
    expect(groupOf(view(first.soFar), "sales").pence).toBe(0);
  });

  it("sales typed for the month stay at budget until they are typed, and are the month then", () => {
    const budget = [
      plan("sales_rooms", 3_100_000, { area: "rooms" }),
      plan("sales_spa", 310_000, { area: "spa" }),
    ];
    const rooms = row("sales_rooms", 1, { area: "rooms", source: "takings" });
    const at = soFar([place({ streams: [till(900_000)] })]);
    const none = expectedMonth(
      [rooms, row("sales_spa", null, { area: "spa", source: "not_entered" })],
      budget,
      at,
    );
    expect(sum(none.expected, "sales_spa")).toBe(310_000);
    expect(none.atBudget).toEqual(["sales_spa"]);
    expect(sum(none.expected, "sales_rooms")).toBe(900_000 + 2_100_000);
    const typed = expectedMonth(
      [rooms, row("sales_spa", 280_000, { area: "spa", source: "typed" })],
      budget,
      at,
    );
    expect(sum(typed.expected, "sales_spa")).toBe(280_000);
  });

  it("stock runs with the days only where sales do: beside sales typed for the month it is the month's", () => {
    const budget = [plan("sales_food_drink", 310_000), plan("stock_food", 93_000)];
    const typed = [row("sales_food_drink", 310_000, { source: "typed" })];
    const stock = (pence: number, sales: FinRow[], at: SoFar) =>
      sum(expectedMonth([...sales, row("stock_food", pence)], budget, at).expected, "stock_food");
    // All of the month is sold and all of its stock is bought: nothing is over.
    expect(stock(93_000, typed, soFar([place()]))).toBe(93_000);
    expect(stock(40_000, typed, soFar([place()]))).toBe(93_000);
    expect(stock(95_000, typed, soFar([place()]))).toBe(95_000);
    const daily = soFar([place({ streams: [till(100_000, { line: "sales_food_drink" })] })]);
    expect(stock(40_000, [row("sales_food_drink", 1, { source: "takings" })], daily)).toBe(103_000);
  });

  it("clocked pay is taken up to the last day with sales, employer costs too", () => {
    const e = expectedMonth(
      [
        row("wages", 999, { area: "rooms", status: "estimate", source: "clock" }),
        row("employer_costs", 99, { area: "rooms", status: "estimate", source: "clock" }),
        row("agency", 5_000, { area: "rooms" }),
      ],
      [plan("wages", 310_000, { area: "rooms" })],
      soFar([place({ wages: [pay(100_000), pay(12_000, "employer_costs")] })]),
    );
    expect(sum(e.soFar, "wages")).toBe(100_000);
    expect(sum(e.expected, "wages")).toBe(310_000);
    expect(sum(e.expected, "employer_costs")).toBe(12_000);
    expect(sum(e.expected, "agency")).toBe(5_000);
  });

  it("somebody without a pay rate: no wages, no profit", () => {
    const e = expectedMonth(
      [row("wages", null, { area: "rooms", source: "clock" })],
      [plan("wages", 310_000, { area: "rooms" }), plan("sales_rooms", 1, { area: "rooms" })],
      soFar([place({ wages: [pay(null)] })]),
    );
    expect(groupOf(view(e.expected), "wages").pence).toBeNull();
    expect(groupOf(view(e.expected), "ebitda").pence).toBeNull();
  });

  it("wages typed as a bill are the month, or its budget while they are less", () => {
    const of = (pence: number) =>
      sum(
        expectedMonth(
          [row("wages", pence)],
          [plan("wages", 310_000)],
          soFar([place({ wages: [] })]),
        ).expected,
        "wages",
      );
    expect([of(100_000), of(320_000)]).toEqual([310_000, 320_000]);
  });

  it("pay that is hidden in the month or only in the budget hides the profit", () => {
    const hidden = { area: "all", status: "hidden", source: "not_released" } as const;
    const wages = plan("wages", 0, {
      amountPence: null,
      status: "hidden",
      source: "budget_wages",
    });
    const sales = [
      row("sales_rooms", 1, { area: "rooms", source: "takings" }),
      plan("sales_rooms", 310_000, { area: "rooms" }),
    ];
    const at = soFar([place({ streams: [till(100_000)], wages: null })]);
    for (const actual of [[sales[0], row("wages", null, hidden)], [sales[0]]]) {
      const now = view(expectedMonth(actual, [sales[1], wages], at).expected);
      expect(groupOf(now, "ebitda")).toMatchObject({ pence: null, word: "hidden" });
      expect(groupOf(now, "sales").pence).toBe(310_000);
    }
  });

  it("a line of the budget that nobody filled in is not £0", () => {
    const e = expectedMonth(
      [row("energy", 5)],
      [plan("energy", 0, { amountPence: null, status: "missing" })],
      soFar([place()]),
    );
    expect(groupOf(view(e.expected), "shared").pence).toBeNull();
  });

  it("two sources to choose from stay open; what the business pays for the property is left there", () => {
    const e = expectedMonth(
      [
        row("cleaning", null, { status: "choose_source" }),
        row("rent", null, { status: "held_by_business", source: "business_wide" }),
      ],
      [plan("cleaning", 10), plan("rent", 10)],
      soFar([place()]),
    );
    expect(groupOf(view(e.expected), "shared").pence).toBeNull();
    expect(e.expected.filter((r) => r.line === "rent")).toHaveLength(1);
  });

  it("without a budget there is only what was sold and spent so far", () => {
    const e = expectedMonth(
      [row("sales_rooms", 5, { area: "rooms", source: "takings" })],
      null,
      soFar([place({ streams: [till(100)] })]),
    );
    expect(e.expected).toEqual([]);
    expect(sum(e.soFar, "sales_rooms")).toBe(100);
  });

  it("the parts of the business still add up, whatever part a bill was entered for", () => {
    const e = expectedMonth(
      [row("laundry", 30, { area: "spa" })],
      [plan("laundry", 60, { area: "rooms" }), plan("laundry", 40, { area: "spa" })],
      soFar([place()]),
    );
    expect(sum(e.expected, "laundry")).toBe(100);
    const other = expectedMonth(
      [row("laundry", 90, { area: "events" })],
      [plan("laundry", 60, { area: "rooms" }), plan("laundry", 40, { area: "spa" })],
      soFar([place()]),
    );
    expect(sum(other.expected, "laundry")).toBe(100);
  });

  it("what the business gave as the whole business counts one property's missing wages at budget", () => {
    const boat = place({ locationId: "boat", lastDay: "2026-12-31" });
    const e = expectedMonth(
      [
        row("wages", 1, { area: "rooms", status: "estimate", source: "clock" }),
        row("wages", null, { locationId: "boat", source: "not_entered" }),
      ],
      [plan("wages", 620_000, { locationId: null })],
      soFar([place({ lastDay: "2026-12-31", wages: [pay(300_000)] }), boat], "2026-12-31"),
    );
    expect(sum(e.expected, "wages")).toBe(300_000 + 310_000);
    expect(e.atBudget).toEqual(["wages"]);
  });
});

describe("what the review of 27/12/2026 found", () => {
  const events = { area: "events" as const };
  it("events or treatments with nothing finished yet have sold nothing so far, not their whole budget", () => {
    const { expected, atBudget } = expectedMonth(
      [],
      [plan("sales_events", 3_100_000, events)],
      soFar([place({ lastDay: "2026-12-28" })], "2026-12-28"),
    );
    expect(sum(expected, "sales_events")).toBe(300_000);
    expect(atBudget).toEqual([]);
  });

  it("before the first day is over nothing is taken off", () => {
    const { expected } = expectedMonth(
      [],
      [plan("sales_events", 3_100_000, events)],
      soFar([place({ lastDay: "2026-11-30" })], "2026-11-30"),
    );
    expect(sum(expected, "sales_events")).toBe(3_100_000);
  });

  it("the rent of one property says nothing about that of another", () => {
    const whole = [plan("rent", 1_000_000, { locationId: null })];
    const at = soFar([place(), place({ locationId: "boat" })]);
    const house = row("rent", 600_000, { source: "regular" });
    const boat = { locationId: "boat", source: "regular" };
    const end = (rows: FinRow[]) => sum(expectedMonth(rows, whole, at).expected, "rent");
    expect(end([house])).toBe(1_000_000);
    expect(end([house, row("rent", null, { ...boat, source: "not_entered" })])).toBe(1_000_000);
    expect(end([house, row("rent", 300_000, boat)])).toBe(900_000);
    // what the business pays itself is for all of them
    expect(end([row("rent", 900_000, { source: "regular", locationId: null })])).toBe(900_000);
  });

  it("a property closed since the month began has sold nothing yet: its sales are not unknown", () => {
    const shut = place({
      lastDay: "2026-12-03",
      closed: ["2026-12-01", "2026-12-02", "2026-12-03"],
      streams: [till(0, { days: [] })],
    });
    const { expected } = expectedMonth(
      [row("sales_rooms", null, { area: "rooms", source: "takings" })],
      [plan("sales_rooms", 2_800_000, { area: "rooms" })],
      soFar([shut], "2026-12-03"),
    );
    expect(sum(expected, "sales_rooms")).toBe(2_800_000);
  });
});

describe("hours and rate", () => {
  it("V8: 400 hours at £14 to 430 at £14.50 is £420 of hours and £215 of rate", () => {
    const d = hoursAndRate(
      { minutes: 400 * 60, pence: 400 * 1400 },
      { minutes: 430 * 60, pence: 430 * 1450 },
    );
    expect(d).toEqual({ hours: 42_000, rate: 21_500 });
  });

  it("always adds up to the penny; without planned hours there is no split", () => {
    const [a, b] = [
      { minutes: 7_777, pence: 123_457 },
      { minutes: 8_191, pence: 131_071 },
    ];
    const d = hoursAndRate(a, b)!;
    expect(d.hours + d.rate).toBe(b.pence - a.pence);
    expect(hoursAndRate({ minutes: 0, pence: 0 }, b)).toBeNull();
  });
});

it("reads the answer of the database", () => {
  const read = soFarSchema.parse({
    month: DEC,
    over_to: "2026-12-10",
    places: [
      {
        location_id: null,
        last_day: "2026-12-10",
        missing: [{ day: "2026-12-04", sales: ["sales_rooms"] }],
        closed: [],
        streams: [{ line: "sales_rooms", pence: null, days: [], weekday: null }],
        wages: null,
      },
    ],
  });
  expect(read.places[0]).toMatchObject({ locationId: null, wages: null, lastDay: "2026-12-10" });
});
