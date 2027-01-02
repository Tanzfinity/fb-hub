import { describe, expect, it } from "vitest";
import sheet from "../../../scripts/local-app/finance-example.json";
import {
  HOLD_PAY,
  KEY_FIGURES,
  keyFigures,
  type KeyCounts,
  type KeyInput,
  type KeyKey,
} from "./key-figures";
import { buildView, findRow } from "./profit-loss";
import { LINE_KEYS, lineSection, type FinRow, type LineKey } from "./statement";

/** November 2026 of the example business, worked out by hand in docs/FINANCE_EXAMPLE_MONTH.md. */
const NOV = "2026-11-01";
const ROWS = sheet.rows.map(
  ([place, area, line, pence]) =>
    ({
      locationId: place === "business" ? null : place,
      month: NOV,
      area,
      line,
      amountPence: pence,
      status: "ok",
      source: "bills",
    }) as FinRow,
);
const counts = (id: "house" | "kitchen", over: Partial<KeyCounts> = {}): KeyCounts => {
  const c = sheet.counts[id] as {
    roomsToSell?: number;
    roomsSold?: number;
    covers: number;
    hours: number;
  };
  return {
    location_id: id,
    days: 30,
    rooms_state: c.roomsToSell ? "known" : "not_connected",
    rooms_available: c.roomsToSell ? c.roomsToSell * 30 : null,
    rooms_sold: c.roomsSold ?? null,
    rooms_missing: c.roomsToSell ? 0 : null,
    covers_state: "known",
    covers: c.covers,
    covers_missing: 0,
    hours_state: "known",
    minutes: c.hours * 60,
    ...over,
  };
};
const BOTH = [counts("house"), counts("kitchen")];
const input = (rows: FinRow[], over: Partial<KeyInput> & { seesPay?: boolean } = {}): KeyInput => {
  const { seesPay = true, ...rest } = over;
  const place = over.place ?? null;
  return {
    view: buildView(rows, {
      place,
      seesPay,
      inUse: () => (place ? [place] : ["house", "kitchen"]),
    }),
    rows,
    plan: null,
    drivers: [],
    counts: BOTH,
    month: NOV,
    open: false,
    place,
    without: () => false,
    ...rest,
  };
};
const all = (o: KeyInput) => keyFigures(o).flatMap((g) => g.rows);
const values = (o: KeyInput) =>
  Object.fromEntries(all(o).map((r) => [r.key, r.now.value ?? r.now.why?.key]));
const of = (o: KeyInput, key: KeyKey) => all(o).find((r) => r.key === key)!;
const swap = (line: string, over: Partial<FinRow>, place?: string, area?: string) =>
  ROWS.map((r) =>
    r.line === line && (!place || r.locationId === place) && (!area || r.area === area)
      ? { ...r, ...over }
      : r,
  );

describe("the example month", () => {
  it("has the sheet's profits, from the sales down and from the net profit up", () => {
    const v = input(ROWS).view;
    for (const [key, pence] of Object.entries(sheet.figures.business))
      expect(findRow(v, key)!.cell.pence, key).toBe(pence);
    const cost = (line: string) => findRow(v, line)!.cell.pence!;
    expect(
      findRow(v, "netProfit")!.cell.pence! +
        cost("tax") +
        cost("interest_paid") +
        cost("depreciation"),
    ).toBe(sheet.figures.business.ebitda);
    for (const place of ["house", "kitchen"] as const) {
      const one = input(
        ROWS.filter((r) => r.locationId === place),
        { place },
      ).view;
      for (const [key, pence] of Object.entries(sheet.figures[place]))
        expect(findRow(one, key)!.cell.pence, `${place} ${key}`).toBe(pence);
    }
  });

  it("has the sheet's key figures for the whole business", () => {
    expect(values(input(ROWS))).toEqual({
      roomsSold: 7_000,
      roomRate: 10_500,
      revpar: 7_350,
      trevpar: 16_710,
      goppar: 4_921,
      costPerRoom: 4_166,
      covers: 3_480,
      spendPerHead: 3_044,
      fbGrossProfit: 7_226_375,
      fbGrossMargin: 6_820,
      primeCost: 7_520,
      wages: 3_820,
      salesPerHour: 3_856,
      gop: 5_905_090,
      gopMargin: 2_940,
      ebitda: 3_823_090,
      ebitdaMargin: 1_910,
      netProfit: 2_610_540,
      netMargin: 1_300,
      breakEven: 14_949_373,
    });
  });

  it("has no rooms and no net profit for the restaurant", () => {
    const o = input(
      ROWS.filter((r) => r.locationId === "kitchen"),
      { place: "kitchen", counts: [counts("kitchen")] },
    );
    expect(keyFigures(o).map((g) => g.group)).toEqual(["food_drink", "business"]);
    expect(values(o)).toMatchObject({ covers: 1_980, spendPerHead: 3_000, ebitda: 346_750 });
    expect(values(o)).not.toHaveProperty("netProfit");
  });
});

describe("a figure is left out, with the reason, when something it needs is not whole", () => {
  it("a missing cost takes every figure that holds it, and no other", () => {
    const o = input(swap("stock_food", { amountPence: null, status: "missing" }, "kitchen"));
    for (const key of [
      "fbGrossProfit",
      "primeCost",
      "gop",
      "ebitda",
      "goppar",
      "breakEven",
      "netProfit",
    ] as const)
      expect(of(o, key).now.why, key).toMatchObject({ key: "missing", lines: ["stock_food"] });
    expect(values(o)).toMatchObject({
      roomRate: 10_500,
      spendPerHead: 3_044,
      wages: 3_820,
      trevpar: 16_710,
    });
  });

  it("wages as a share of sales that are missing: the sales are missing, not a match of accounts", () => {
    const o = input(swap("sales_rooms", { amountPence: null, status: "missing" }));
    expect(of(o, "wages").now.why).toEqual({ key: "missing", lines: ["sales_rooms"] });
  });

  it("rooms: no hotel system, no number of rooms, or a night without a figure", () => {
    const rooms = (over: Partial<KeyCounts>) =>
      of(input(ROWS, { counts: [counts("house", over), counts("kitchen")] }), "roomRate").now.why;
    expect(rooms({ rooms_state: "not_connected" })).toEqual({
      key: "rooms_not_connected",
      places: ["house"],
    });
    expect(rooms({ rooms_state: "no_rooms_to_sell" })).toEqual({
      key: "no_rooms_to_sell",
      places: ["house"],
    });
    expect(rooms({ rooms_missing: 3 })).toEqual({
      key: "rooms_missing",
      places: ["house"],
      days: 3,
    });
    expect(rooms({ rooms_sold: 0 })).toEqual({ key: "no_rooms_sold" });
    expect(rooms({ days: 0 })).toEqual({ key: "not_begun" });
  });

  it("covers: typed sales, none at all, or some days without", () => {
    const covers = (over: Partial<KeyCounts>) =>
      of(input(ROWS, { counts: [counts("house"), counts("kitchen", over)] }), "spendPerHead").now
        .why;
    expect(covers({ covers_state: "not_takings" })).toEqual({
      key: "not_takings",
      places: ["kitchen"],
    });
    expect(covers({ covers_state: "none" })).toEqual({ key: "no_covers", places: ["kitchen"] });
    expect(covers({ covers_missing: 2 })).toEqual({
      key: "covers_missing",
      places: ["kitchen"],
      days: 2,
    });
  });

  it("accounts of the whole business don't say which property sold rooms, so every one that sells them is asked", () => {
    const rows = ROWS.map((r) => ({ ...r, locationId: null }));
    expect(of(input(rows), "roomRate").now.why).toEqual({
      key: "rooms_not_connected",
      places: ["kitchen"],
    });
    const without = (place: string) => place === "kitchen";
    expect(
      of(input(rows, { without: (p, l) => l === "sales_rooms" && without(p) }), "roomRate").now
        .value,
    ).toBe(10_500);
  });

  it("stock or wages in one sum for several parts would make food and drink look cheap", () => {
    expect(
      of(input(swap("stock_drink", { area: "shared" }, "house")), "fbGrossProfit").now.why,
    ).toEqual({
      key: "not_split_at",
      lines: ["stock_drink"],
      places: ["house"],
    });
    const rows = ROWS.map((r) =>
      lineSection(r.line) === "wages" ? { ...r, area: "shared" as const } : r,
    );
    expect(values(input(rows))).toMatchObject({
      primeCost: "not_split_at",
      costPerRoom: "not_split_at",
      wages: 3_820,
    });
  });

  it("a cost without an amount is not entered, not one sum for several parts", () => {
    const without = (line: string) =>
      ROWS.filter((r) => r.line !== line || r.locationId !== "house");
    const noPay = ROWS.filter((r) => lineSection(r.line) !== "wages" || r.locationId !== "house");
    const gap = (line: string, status: FinRow["status"]): FinRow => ({
      ...ROWS[0],
      locationId: "house",
      area: "shared",
      line: line as LineKey,
      amountPence: null,
      status,
    });
    const why = (rows: FinRow[], key: KeyKey) => of(input(rows), key).now.why;
    const entered = { key: "none_entered", lines: ["wages"], places: ["house"] };
    expect(why([...noPay, gap("wages", "missing")], "costPerRoom")).toEqual(entered);
    expect(why([...noPay, gap("wages", "missing")], "primeCost")).toEqual(entered);
    // Somewhere to choose or to connect: there may be an amount, so it isn't said that nobody entered one.
    for (const status of ["choose_source", "not_connected"] as const)
      expect(why([...noPay, gap("wages", status)], "costPerRoom")).toEqual({
        key: "missing",
        lines: ["wages"],
      });
    expect(
      why([...without("stock_drink"), gap("stock_drink", "missing")], "fbGrossProfit"),
    ).toEqual({ key: "none_entered", lines: ["stock_drink"], places: ["house"] });
    // One sum beside a gap is still one sum.
    const sum = { ...gap("wages", "ok"), amountPence: 500_000 };
    expect(why([...noPay, sum, gap("employer_costs", "missing")], "costPerRoom")).toEqual({
      key: "not_split_at",
      lines: ["wages"],
      places: ["house"],
    });
  });

  it("in a month that is not over, money is not divided by the nights so far", () => {
    const now = values(input(ROWS, { open: true }));
    for (const key of ["roomRate", "revpar", "goppar", "spendPerHead", "salesPerHour", "breakEven"])
      expect(now[key], key).toBe("not_over");
    expect(now).toMatchObject({ roomsSold: 7_000, covers: 3_480, ebitda: 3_823_090 });
  });

  it("no sales is no 0%, and a cost of more than it sells has no break-even", () => {
    expect(values(input(ROWS.filter((r) => lineSection(r.line) !== "sales")))).toMatchObject({
      wages: "no_sales",
      ebitdaMargin: "no_sales",
    });
    expect(values(input(swap("commissions", { amountPence: 40_000_000 }))).breakEven).toBe(
      "no_margin",
    );
  });

  it("a cost that the business holds leaves the property's break-even out, and names it", () => {
    const o = input(
      swap("rent", { amountPence: null, status: "held_by_business" }).filter(
        (r) => r.locationId === "house",
      ),
      { place: "house", counts: [counts("house")] },
    );
    expect(of(o, "breakEven").now.why).toEqual({ key: "held", lines: ["rent"] });
  });
});

describe("beside the budget", () => {
  const plan = buildView(ROWS, { place: null, seesPay: true, inUse: () => [] });
  const drivers = [
    { driver: "rooms_available", value: 40 },
    { driver: "rooms_sold_bp", value: 6_875 },
    { driver: "covers", value: 3_500 },
  ];
  it("the budget's own rooms and covers, never the counted ones", () => {
    const o = input(ROWS, { plan, drivers });
    // 68.75%, rounded once to what is shown.
    expect(of(o, "roomsSold").plan).toEqual({ value: 6_880 });
    // £88,200.00 ÷ 825 rooms
    expect(of(o, "roomRate").plan).toEqual({ value: 10_691 });
    expect(of(o, "spendPerHead").plan).toEqual({ value: 3_026 });
    expect(of(o, "salesPerHour").plan?.why).toEqual({ key: "not_set" });
    expect(of(input(ROWS, { plan }), "roomsSold").plan?.why).toEqual({ key: "not_set" });
    expect(of(input(ROWS), "roomsSold").plan).toBeNull();
  });
  it("not when the budget has the wages in another part", () => {
    const moved = buildView(
      ROWS.map((r) => (lineSection(r.line) === "wages" ? { ...r, area: "shared" as const } : r)),
      { place: null, seesPay: true, inUse: () => [] },
    );
    const o = input(ROWS, { plan: moved, drivers });
    expect(of(o, "primeCost").plan?.why).toEqual({ key: "not_alike" });
    expect(of(o, "fbGrossMargin").plan).toEqual({ value: 6_820 });
    expect(of(o, "wages").plan).toEqual({ value: 3_820 });
  });
});

describe("hidden pay", () => {
  const hide = (rows: FinRow[], area?: string) =>
    rows.map((r) =>
      lineSection(r.line) === "wages" && (!area || r.area === area)
        ? { ...r, amountPence: null, status: "hidden" as const, source: "few_people" }
        : r,
    );
  it("takes every figure that holds pay with it, also the hours", () => {
    const o = input(hide(ROWS), { seesPay: false });
    for (const r of all(o))
      if (HOLD_PAY.has(r.key))
        expect(r.now, r.key).toEqual({ value: null, why: { key: "hidden" } });
      else expect(r.now.value, r.key).not.toBeNull();
    expect(new Set(HOLD_PAY)).toEqual(
      new Set(
        Object.values(KEY_FIGURES)
          .flatMap((g) => Object.keys(g) as KeyKey[])
          .filter((k) => of(o, k).now.value === null),
      ),
    );
  });

  it("also in the budget, beside a wage bill that can be seen", () => {
    const plan = buildView(hide(ROWS), { place: null, seesPay: false, inUse: () => [] });
    for (const r of all(input(ROWS, { plan, drivers: [{ driver: "rooms_available", value: 40 }] })))
      if (HOLD_PAY.has(r.key)) expect(r.plan?.value, r.key).toBeNull();
  });

  it("when an accounts total covers the parts, no part is worked out without its wages", () => {
    const rows = [
      ...hide(ROWS).filter((r) => lineSection(r.line) !== "wages"),
      {
        ...ROWS[0],
        area: "all",
        line: "wages",
        amountPence: null,
        status: "hidden",
        source: "accounts_pay",
      } as FinRow,
    ];
    expect(values(input(rows, { seesPay: false }))).toMatchObject({
      primeCost: "hidden",
      costPerRoom: "hidden",
      wages: "hidden",
    });
  });

  it("whatever is hidden and whatever it is, the figures say the same", () => {
    let n = 7;
    const random = (most: number) => (n = (n * 48_271) % 2_147_483_647) % most;
    const areas = ["rooms", "food_drink", "shared"];
    for (let i = 0; i < 300; i++) {
      const rows = ROWS.filter(() => random(10) > 0).map((r) => ({
        ...r,
        amountPence: random(3_000_000),
      }));
      const kept = areas.filter(() => random(3) > 0);
      const total = (pay: number) =>
        rows.map((r) =>
          lineSection(r.line) === "wages" && !kept.includes(r.area)
            ? { ...r, amountPence: pay, status: "hidden" as const, source: "few_people" }
            : r,
        );
      // Were an amount ever sent with a hidden row, nothing here may show it.
      const [a, b] = [1, 900_000].map((pay) => values(input(total(pay), { seesPay: false })));
      expect(a, `round ${i}`).toEqual(b);
      if (total(1).some((r) => r.status === "hidden"))
        for (const key of HOLD_PAY)
          // without sales of rooms or food there is no such figure
          if (key in a) expect(a[key], `${key}, round ${i}`).toBeTypeOf("string");
    }
  });
});

it("every line of the example is one that Finance knows", () => {
  for (const r of ROWS) expect(LINE_KEYS).toContain(r.line);
});
