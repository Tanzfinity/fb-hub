import { describe, expect, it } from "vitest";
import {
  canSpend,
  cashTotals,
  cashWeeks,
  firstBelow,
  lowestWeek,
  whatIf,
  type CashMove,
  type Held,
} from "./cash-flow";

const none: Held = { deposits: [], vouchers: 0, tips: 0 };
const move = (over: Partial<CashMove>): CashMove => ({
  on_day: "2027-01-04",
  due_on: "2027-01-04",
  part: "sales_food_drink",
  what: null,
  pence: 1000,
  vat_pence: 0,
  sure: "expected",
  source_kind: "sales",
  source_id: null,
  item_key: null,
  state: "ahead",
  event_day: null,
  ...over,
});
// A small generator with a fixed start, so a failure is the same every time.
const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

describe("cashWeeks", () => {
  it("adds up in 200 made-up forecasts, each week starting where the last one ended", () => {
    for (let s = 1; s <= 200; s++) {
      const r = random(s);
      const day = (n: number) =>
        new Date(Date.UTC(2026, 11, 28) + n * 86400000).toISOString().slice(0, 10);
      const moves = Array.from({ length: 1 + Math.floor(r() * 60) }, () =>
        move({ on_day: day(Math.floor(r() * 96) - 5), pence: Math.floor(r() * 2e6) - 1e6 }),
      );
      const start = Math.floor(r() * 1e7) - 2e6;
      const weeks = cashWeeks(start, "2026-12-30", moves, none);
      expect(weeks).toHaveLength(13);
      weeks.forEach((w, i) => {
        expect(w.open + w.in - w.out).toBe(w.close);
        if (i) expect(w.open).toBe(weeks[i - 1].close);
        expect(w.known + w.estimated).toBe(w.out);
        expect(w.lowDay.pence).toBeLessThanOrEqual(w.close);
        if (!i) expect(w.lowDay.day >= "2026-12-30").toBe(true);
      });
      const inside = moves.filter((m) => m.on_day <= "2027-03-28");
      expect(weeks[12].close).toBe(start + inside.reduce((n, m) => n + m.pence, 0));
    }
  });

  it("puts what moved between the balance and this week in the first week's start", () => {
    const [first] = cashWeeks(
      1000,
      "2027-01-05",
      [move({ on_day: "2027-01-01", pence: -300 }), move({ on_day: "2027-01-05", pence: 50 })],
      none,
    );
    expect(first).toMatchObject({ start: "2027-01-04", open: 700, in: 50, out: 0, close: 750 });
  });

  it("keeps a Sunday in its own week across the change to summer time", () => {
    const weeks = cashWeeks(
      0,
      "2027-03-22",
      [move({ on_day: "2027-03-28", pence: 5 }), move({ on_day: "2027-03-29", pence: 7 })],
      none,
    );
    expect(weeks.slice(0, 2).map((w) => [w.start, w.in])).toEqual([
      ["2027-03-22", 5],
      ["2027-03-29", 7],
    ]);
  });

  it("leaves out what has left the bank already", () => {
    const [w] = cashWeeks(100, "2027-01-04", [move({ pence: -40, state: "left" })], none);
    expect(w.close).toBe(100);
  });

  it("leaves out money in that was due before the balance, until somebody says that it hasn't come", () => {
    const [w] = cashWeeks(100, "2027-01-04", [move({ pence: 40, state: "unsure" })], none);
    expect(w).toMatchObject({ close: 100, in: 0, moves: [] });
  });

  it("holds guests' money until the week of their event, and vouchers and tips all along", () => {
    const weeks = cashWeeks(
      100_000,
      "2027-01-04",
      [
        // paid in week 2 for an event in week 4
        move({ part: "events", on_day: "2027-01-12", event_day: "2027-01-27", pence: 5000 }),
        // paid on the day itself: never held
        move({ part: "events", on_day: "2027-01-20", event_day: "2027-01-20", pence: 900 }),
      ],
      { deposits: [{ event_day: "2027-01-14", pence: 3000 }], vouchers: 200, tips: 50 },
    );
    expect(weeks.slice(0, 5).map((w) => w.held)).toEqual([3250, 5250, 5250, 250, 250]);
  });
});

describe("canSpend", () => {
  // The drawing: £66,000 at the lowest, £4,000 of guests in that week, a minimum of £60,000.
  const weeks = cashWeeks(
    8_400_000,
    "2026-12-28",
    [
      move({ on_day: "2027-02-02", part: "vat", source_kind: "vat", pence: -1_800_000 }),
      move({ on_day: "2027-02-09", pence: 600_000 }),
    ],
    { deposits: [{ event_day: "2027-02-20", pence: 400_000 }], vouchers: 0, tips: 0 },
  );
  it("is the lowest week less guests' money less the minimum", () => {
    expect(canSpend(weeks, 6_000_000)).toBe(200_000);
    expect(lowestWeek(weeks)).toMatchObject({ start: "2027-02-01", close: 6_600_000 });
    expect(lowestWeek(weeks).biggest).toBe("vat");
  });
  it("is the lowest day, also when the week ends higher: suppliers on Tuesday, card money on Friday", () => {
    const dip = cashWeeks(
      5_000_000,
      "2027-01-04",
      [
        move({ on_day: "2027-01-05", part: "suppliers", source_kind: "bill", pence: -4_000_000 }),
        move({ on_day: "2027-01-08", pence: 4_000_000 }),
      ],
      { deposits: [{ event_day: "2027-01-06", pence: 100_000 }], vouchers: 0, tips: 0 },
    );
    expect(dip[0].lowDay).toEqual({ day: "2027-01-05", pence: 1_000_000, held: 100_000 });
    expect(dip[0].dips).toBe(true);
    expect(canSpend(dip, 500_000)).toBe(400_000);
    expect(firstBelow(dip, 900_001)?.start).toBe("2027-01-04");
    expect(firstBelow(dip, 900_000)).toBeNull();
    expect(lowestWeek(dip).biggest).toBe("suppliers");
  });
  it("is never more than what is there today", () => {
    const up = cashWeeks(1000, "2027-01-04", [move({ on_day: "2027-01-04", pence: 500 })], none);
    expect(canSpend(up, 0)).toBe(1000);
  });
  it("starts from today: a low day earlier this week is over", () => {
    const moves = [
      move({ on_day: "2027-01-05", part: "suppliers", source_kind: "payment", pence: -900_000 }),
      move({ on_day: "2027-01-06", part: "owner", source_kind: "plan", pence: 5_000_000 }),
    ];
    const friday = cashWeeks(1_000_000, "2027-01-08", moves, none);
    expect(friday[0].lowDay).toEqual({ day: "2027-01-08", pence: 5_100_000, held: 0 });
    expect(friday[0]).toMatchObject({ open: 1_000_000, close: 5_100_000, dips: false });
    expect(canSpend(friday, 500_000)).toBe(4_600_000);
    expect(firstBelow(friday, 500_000)).toBeNull();
    const tuesday = cashWeeks(1_000_000, "2027-01-05", moves, none);
    expect(tuesday[0].dips).toBe(true);
    expect(canSpend(tuesday, 500_000)).toBe(-400_000);
  });
  it("goes below nothing when the minimum is not kept, and is unknown without one", () => {
    expect(canSpend(weeks, 7_000_000)).toBe(-800_000);
    expect(canSpend(weeks, null)).toBeNull();
  });
  it("looks at the week with the least of the business's own money, not the lowest balance", () => {
    const own = cashWeeks(
      1000,
      "2027-01-04",
      [move({ on_day: "2027-01-05", pence: -100 }), move({ on_day: "2027-01-20", pence: 200 })],
      { deposits: [], vouchers: 0, tips: 0 },
    ).map((w, i) => ({ ...w, lowDay: { ...w.lowDay, held: i === 5 ? 900 : 0 } }));
    expect(lowestWeek(own).start).toBe("2027-02-08");
    expect(canSpend(own, 0)).toBe(200);
  });
});

describe("cashTotals", () => {
  it("shows the money of running the business, less big purchases, then loans and the owner", () => {
    const totals = cashTotals(
      cashWeeks(
        0,
        "2027-01-04",
        [
          move({ pence: 10_000 }),
          move({ part: "wages", pence: -4000 }),
          move({ part: "vat", pence: -1000 }),
          move({ part: "purchases", pence: -2500 }),
          move({ part: "loans", pence: -700 }),
          move({ part: "owner", pence: 300 }),
        ],
        none,
      ),
    );
    expect(totals).toEqual({
      running: 5000,
      purchases: -2500,
      free: 2500,
      loans: -700,
      owner: 300,
      change: 2100,
    });
  });
});

describe("whatIf", () => {
  const moves = [
    move({ on_day: "2027-01-05", pence: 12_000, vat_pence: 2000 }),
    move({ on_day: "2027-02-10", pence: 6000, vat_pence: 1000 }),
    move({ on_day: "2027-01-10", part: "events", source_kind: "invoice", pence: 5000 }),
    move({ on_day: "2027-01-04", part: "events", source_kind: "event_payment", pence: 100 }),
    move({ on_day: "2027-01-29", part: "wages", source_kind: "wages", pence: -4000 }),
    move({
      on_day: "2027-01-20",
      part: "suppliers",
      source_kind: "bill",
      sure: "known",
      pence: -900,
    }),
    move({
      on_day: "2027-03-05",
      part: "vat",
      source_kind: "vat",
      what: "2027-01-01",
      pence: -3000,
    }),
    move({
      on_day: "2027-02-01",
      part: "purchases",
      source_kind: "purchase",
      sure: "expected",
      source_id: "p1",
      pence: -7000,
    }),
  ];
  const pence = (list: CashMove[]) => list.map((m) => m.pence);
  it("lowers only sales, and the VAT of the months that are lower", () => {
    // January's sales have £20 of VAT: 10% less is £2. February's VAT is due later.
    expect(
      pence(whatIf(moves, { kind: "sales", bp: 1000 }, { today: "2027-01-04", vatEvery: 1 })),
    ).toEqual([10_800, 5400, 5000, 100, -4000, -900, -2800, -7000]);
  });
  it("moves event money that has not come yet by two weeks", () => {
    const late = whatIf(moves, { kind: "events" }, { today: "2027-01-04", vatEvery: 1 });
    expect(late.map((m) => m.on_day).slice(2, 4)).toEqual(["2027-01-24", "2027-01-04"]);
  });
  it("raises costs that are only estimated: a bill stays what it is", () => {
    expect(
      pence(whatIf(moves, { kind: "costs", bp: 500 }, { today: "2027-01-04", vatEvery: 1 })),
    ).toEqual([12_000, 6000, 5000, 100, -4200, -900, -3000, -7000]);
  });
  it("adds a purchase, or takes one out", () => {
    const o = { today: "2027-01-04", vatEvery: 1 };
    expect(whatIf(moves, { kind: "without", id: "p1" }, o)).toHaveLength(7);
    const more = whatIf(moves, { kind: "buy", day: "2027-01-01", pence: 6200 }, o);
    // in the past: this week
    expect(more.at(-1)).toMatchObject({ on_day: "2027-01-04", part: "purchases", pence: -6200 });
  });
  it("changes nothing that was given to it", () => {
    const before = JSON.stringify(moves);
    whatIf(moves, { kind: "sales", bp: 5000 }, { today: "2027-01-04", vatEvery: 3 });
    expect(JSON.stringify(moves)).toBe(before);
  });
});
