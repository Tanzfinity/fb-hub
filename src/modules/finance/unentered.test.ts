import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import sheet from "../../../scripts/local-app/finance-example.json";
import { keyFigures, type KeyCounts, type KeyInput, type KeyKey } from "./key-figures";
import { keySections } from "./key-words";
import { canBeNothing } from "./missing";
import { gapsOf, monthGaps } from "./month-gaps";
import { againstOf, businessOwn, groupOf, overviewRows, placeStatus } from "./overview";
import { amountWords, differenceOf, monthList, rowNotes, type Say } from "./pl-words";
import { buildView, findRow, periodOf, unenteredOf, unenteredRows } from "./profit-loss";
import { profitLossFindings, profitLossSections } from "./profit-loss-file";
import type { FinanceSetup } from "./setup";
import { lineSection, type Area, type FinRow, type LineKey } from "./statement";

/** Costs that a budget has and nobody entered, months that are not over, and what else the sums and screens review found. */
const t = createTranslator({ locale: "en-GB", messages, namespace: "finance" }) as unknown as Say;
const NOV = "2026-11-01";
const OCT = "2026-10-01";
const row = (line: string, amountPence: number | null, over: Partial<FinRow> = {}): FinRow =>
  ({
    locationId: "kitchen",
    month: NOV,
    area: "shared",
    line,
    amountPence,
    status: "ok",
    source: "bills",
    ...over,
  }) as FinRow;
const ALL = sheet.rows.map(([place, area, line, pence]) =>
  row(line as string, pence as number, {
    locationId: place === "business" ? null : (place as string),
    area: area as Area,
  }),
);
const KITCHEN = ALL.filter((r) => r.locationId === "kitchen");
const view = (
  rows: FinRow[],
  over: { place?: string | null; seesPay?: boolean; open?: boolean } = {},
) => {
  const { place = "kitchen", seesPay = true, open = false } = over;
  return buildView(rows, { place, seesPay, open, inUse: () => ["house", "kitchen"] });
};
/** The month without these lines, and the rows that say that the budget has them. */
const without = (rows: FinRow[], ...lines: LineKey[]) => [
  ...rows.filter((r) => !lines.includes(r.line)),
  ...unenteredRows(
    rows
      .filter((r) => lines.includes(r.line))
      .map((r) => ({
        location_id: r.locationId,
        anywhere: false,
        month: r.month,
        line: r.line,
        area: r.area as Area,
      })),
  ),
];
const NONE: LineKey[] = ["stock_drink", "card_fees", "marketing"];

describe("a budgeted cost that nobody entered", () => {
  const now = view(without(KITCHEN, ...NONE));
  const plan = view(KITCHEN);

  it("is never £0.00: the line and its group say so, and the totals keep their amount", () => {
    for (const k of NONE) {
      const r = findRow(now, k)!;
      expect(amountWords(t, r.cell)).toBe("None entered");
      expect(r.cell.unentered).toEqual([k]);
    }
    expect(amountWords(t, groupOf(now, "direct"))).toBe("None entered");
    const ebitda = findRow(now, "ebitda")!;
    expect(ebitda.cell.pence).toBe(346_750 + 445_500 + 71_280 + 31_000);
    expect(ebitda.cell.unentered).toEqual(NONE);
    expect(rowNotes(t, ebitda)).toEqual([
      "Nothing entered for Drinks bought, Card fees, Marketing.",
    ]);
  });

  it("gives no difference and no verdict, on the line or on any figure with it in", () => {
    const of = (key: string) => {
      const r = findRow(now, key)!;
      return differenceOf(t, now, r.cell, plan, r);
    };
    for (const key of [...NONE, "grossProfit", "gop", "ebitda", "food_drink"]) {
      expect(of(key).pence, key).toBeNull();
      expect(`${of(key).words} ${of(key).verdict}`, key).not.toMatch(/£|Better|Worse|On budget/);
    }
    // What has nothing to do with it is still judged.
    expect(of("rent")).toMatchObject({ pence: 0, verdict: "On budget" });
    expect(of("sales")).toMatchObject({ pence: 0, verdict: "On budget" });
  });

  it("the overview, its status and the file say the same", () => {
    const rows = overviewRows(now, plan, false);
    for (const r of rows)
      expect(r.against!.verdict, r.key).toBe(
        ["sales", "wages", "property"].includes(r.key) ? "same" : null,
      );
    expect(placeStatus(now, plan, false)).toBe("incomplete");
    const input = { view: now, before: null, plan, several: false };
    const [s] = profitLossSections(t, input);
    const line = (name: string) => s.rows.find((r) => r[0] === name)!;
    expect(line("Marketing")[1]).toBe("None entered");
    expect(line("EBITDA").slice(5, 7).join(" ")).not.toMatch(/\d|Better/);
    expect(profitLossFindings(t, [input])).toContainEqual({
      text: "Nothing entered for Drinks bought, Card fees, Marketing. The budget has them, so nothing with them in is compared.",
      problem: true,
    });
    expect(unenteredOf(now)).toEqual(NONE);
  });

  it("any mix of lines: no figure that holds one is ever judged", () => {
    let n = 5;
    const random = (most: number) => (n = (n * 48_271) % 2_147_483_647) % most;
    const costs = [...new Set(KITCHEN.map((r) => r.line))].filter(
      (k) => lineSection(k) !== "sales",
    );
    for (let i = 0; i < 300; i++) {
      const gone = costs.filter(() => random(4) === 0);
      const v = view(without(KITCHEN, ...gone));
      const rows = [...v.sections.flatMap((s) => s.rows), ...v.parts];
      for (const r of rows) {
        const d = differenceOf(t, v, r.cell, plan, r);
        const holds =
          r.kind === "line"
            ? gone.includes(r.key as LineKey)
            : ({ grossProfit: ["stock"], gop: ["stock", "wages", "direct", "shared"] }[r.key]?.some(
                (s) => gone.some((k) => lineSection(k) === s),
              ) ?? (r.key === "ebitda" ? gone.length > 0 : r.key === "sales" ? false : null));
        if (holds === null) continue;
        expect(d.pence === null, `${r.key} ${gone.join()}`).toBe(holds);
      }
    }
  });

  it("over several months it says in which ones, and only the others count", () => {
    const oct = without(KITCHEN, "marketing").map((r) => ({ ...r, month: OCT }));
    const v = view([...oct, ...KITCHEN]);
    const r = findRow(v, "marketing")!;
    expect(amountWords(t, r.cell)).toBe("£310.00");
    expect(rowNotes(t, r, true)).toEqual(["Nothing entered in October 2026."]);
    const both = view([...KITCHEN, ...KITCHEN.map((x) => ({ ...x, month: OCT }))]);
    // The row says in which month; the difference doesn't repeat it.
    expect(differenceOf(t, v, r.cell, both, r)).toEqual({
      pence: null,
      words: "Not compared",
      verdict: "Not compared",
    });
    // Three months in a row or more are said as one.
    expect(monthList(t, ["2026-01-01", "2026-02-01", "2026-03-01", "2026-05-01", OCT])).toBe(
      "January 2026 to March 2026, May 2026, October 2026",
    );
    expect(monthList(t, [OCT, NOV])).toBe("October 2026, November 2026");
  });

  it("what neither the records nor the budget have is not on budget", () => {
    // The year before has the row, so it is on the page.
    for (const r of [
      { key: "spa", kind: "profit" },
      { key: "laundry", kind: "line" },
    ] as const) {
      expect(findRow(plan, r.key), r.key).toBeUndefined();
      expect(differenceOf(t, plan, null, plan, r), r.key).toEqual({
        pence: null,
        words: "Not compared",
        verdict: "Not compared",
      });
    }
    // £0 in the records is nothing to compare either; an amount without a budget still is.
    const zero = view([...KITCHEN, row("laundry", 0)]);
    expect(
      differenceOf(t, zero, findRow(zero, "laundry")!.cell, plan, { key: "laundry", kind: "line" })
        .pence,
    ).toBeNull();
    const more = view([...KITCHEN, row("laundry", 500)]);
    expect(
      differenceOf(t, more, findRow(more, "laundry")!.cell, plan, { key: "laundry", kind: "line" })
        .pence,
    ).toBe(500);
  });

  it("a missing wage bill makes no good news of its employer costs", () => {
    const rows = [
      ...without(KITCHEN, "employer_costs").filter((r) => r.line !== "wages"),
      row("wages", null, { status: "missing", source: "not_entered" }),
    ];
    const v = view(rows);
    const r = findRow(v, "employer_costs")!;
    expect(differenceOf(t, v, r.cell, plan, r).pence).toBeNull();
  });

  it("£0 that somebody entered, a bill and its credit note, and a cost that isn't used are judged", () => {
    const said = [
      ...KITCHEN.filter((r) => r.line !== "marketing"),
      row("marketing", 0, { source: "nothing_spent" }),
    ];
    for (const rows of [said, [...KITCHEN, row("marketing", -31_000)]]) {
      const v = view(rows);
      const r = findRow(v, "marketing")!;
      expect(amountWords(t, r.cell)).toBe("£0.00");
      expect(differenceOf(t, v, r.cell, plan, r)).toMatchObject({
        pence: -31_000,
        verdict: "Better than budget",
      });
    }
    // Not used: no row at all, and nobody is asked for it.
    const v = view(KITCHEN.filter((r) => r.line !== "marketing"));
    const [s] = profitLossSections(t, { view: v, before: null, plan, several: false });
    const line = s.rows.find((r) => r[0] === "Marketing")!;
    expect([line[1], line[5], line[6]]).toEqual(["None", -31_000, "Better than budget"]);
  });

  it("the whole business: what no property has belongs to none of them, and is not the business's own", () => {
    const rows = [
      ...ALL,
      ...unenteredRows([
        { location_id: null, anywhere: true, month: NOV, line: "training", area: "shared" },
      ]),
    ];
    expect(findRow(view(rows, { place: null }), "ebitda")!.cell.unentered).toEqual(["training"]);
    expect(groupOf(businessOwn(rows, true)!, "ebitda").unentered).toEqual([]);
  });

  it("hidden pay stays hidden, and the lines that are not entered say nothing about it", () => {
    const rows = without(KITCHEN, "marketing").map((r) =>
      lineSection(r.line) === "wages"
        ? { ...r, amountPence: null, status: "hidden" as const, source: "few_people" }
        : r,
    );
    const v = view(rows, { seesPay: false });
    const c = findRow(v, "ebitda")!.cell;
    expect([c.word, c.pence]).toEqual(["hidden", null]);
    expect(againstOf("ebitda", c, groupOf(plan, "ebitda")).pence).toBeNull();
    expect(placeStatus(v, plan, false)).toBe("hidden");
    expect(amountWords(t, findRow(v, "marketing")!.cell)).toBe("None entered");
  });

  it("is in the list of what is still needed, once, and leaves the month not complete", () => {
    const setup = {
      whole_business: true,
      locations: [{ id: "kitchen", name: "Kitchen", line_choices: [] }],
      closed_locations: [],
    } as unknown as FinanceSetup;
    const base = [
      ...["depreciation", "interest_paid", "tax"].map((line) => ({
        location_id: null,
        area: "shared",
        line,
        status: "ok",
        source: "bills",
      })),
    ];
    const unentered = [
      { location_id: "kitchen", anywhere: false, month: NOV, line: "marketing", area: "shared" },
      { location_id: null, anywhere: true, month: NOV, line: "training", area: "shared" },
    ] as Parameters<typeof unenteredRows>[0];
    const g = monthGaps(setup, { rows: base, days: new Map(), unentered, closed: [] }, NOV);
    expect(g.complete).toBe(false);
    expect(g.missing.get("kitchen")).toEqual([
      { line: "marketing", status: "missing", source: "budgeted", fix: "costs" },
    ]);
    expect(g.missing.get(null)).toEqual([
      { line: "training", status: "missing", source: "budgeted_anywhere", fix: "costs" },
    ]);
    // With one property chosen, only what that property needs.
    expect(gapsOf(g, null)).toBe(g);
    expect([...gapsOf(g, "kitchen").missing.keys()]).toEqual(["kitchen"]);
    expect(gapsOf(g, "kitchen").properties.map((l) => l.id)).toEqual(["kitchen"]);
    expect(gapsOf(g, "house")).toMatchObject({ complete: true, counts: new Map() });
    // A closed month asks for nothing: not for a budgeted cost, a day without takings or depreciation.
    const gone = {
      rows: [],
      days: new Map([["kitchen", [{ day: "2026-11-03", sales: ["sales_food_drink"] }]]]),
      unentered,
    };
    expect(monthGaps(setup, { ...gone, closed: [] }, NOV).counts.size).toBe(2);
    expect(monthGaps(setup, { ...gone, closed: [null, "kitchen"] }, NOV)).toMatchObject({
      complete: true,
      missing: new Map(),
      days: new Map([["kitchen", []]]),
    });
    expect([...monthGaps(setup, { ...gone, closed: ["kitchen"] }, NOV).counts.keys()]).toEqual([
      null,
    ]);
    // A line that is missing already is asked for once.
    const rent = {
      location_id: "kitchen",
      area: "shared",
      line: "marketing",
      status: "missing",
      source: "not_entered",
    };
    expect(
      monthGaps(
        setup,
        { rows: [...base, rent], days: new Map(), unentered, closed: [] },
        NOV,
      ).counts.get("kitchen"),
    ).toBe(1);
    // Depreciation that the budget has and nobody answered is one question, not two.
    const twice = monthGaps(
      setup,
      {
        rows: base.slice(1),
        days: new Map(),
        unentered: [
          { location_id: null, anywhere: true, month: NOV, line: "depreciation", area: "shared" },
        ] as typeof unentered,
        closed: [],
      },
      NOV,
    );
    expect(twice.missing.get(null)?.map((m) => [m.line, canBeNothing(m)])).toEqual([
      ["depreciation", true],
    ]);
    // "Nothing was spent" is for costs without an amount: wages where only agency staff work; not for hours without a rate, sales or what another screen records.
    const gap = ([line, source, fix]: readonly [string, string, string]) =>
      canBeNothing({ line, status: "missing", source, fix } as never);
    expect(gap(["rent", "not_entered", "costs"])).toBe(true);
    expect(gap(["stock_food", "stock_not_entered", "stock"])).toBe(true);
    expect(gap(["wages", "not_entered", "sources"])).toBe(true);
    for (const x of [
      ["wages", "clock", "pay"],
      ["sales_events", "not_entered", "sales"],
      ["repairs", "maintenance_no_cost", "maintenance"],
      ["insurance", "not_entered", "business"],
    ] as const)
      expect(gap(x), x[0]).toBe(false);
    expect(
      monthGaps(setup, { rows: base, days: new Map(), unentered: [], closed: [] }, NOV).complete,
    ).toBe(true);
  });
});

describe("a month that is not over", () => {
  const now = view(KITCHEN, { open: true });
  const plan = view(KITCHEN.map((r) => ({ ...r, amountPence: r.amountPence! * 2 })));
  it("is not judged against a budget for the whole of it, on the page or in a file", () => {
    for (const r of now.sections.flatMap((s) => s.rows))
      expect(differenceOf(t, now, r.cell, plan, r).pence, r.key).toBeNull();
    const [s] = profitLossSections(t, { view: now, before: null, plan, several: false });
    const labels = s.columns.map((c) => c.label);
    expect(labels).toContain("Budget");
    expect(labels).not.toContain("Difference");
    expect(labels).not.toContain("Against budget");
    for (const r of s.rows) expect(r).toHaveLength(labels.length);
    expect(JSON.stringify(s.rows)).not.toMatch(/Better|Worse/);
    expect(
      profitLossFindings(t, [{ view: now, before: null, plan, several: false }]),
    ).toContainEqual({
      text: messages.finance.pl.budget.notOver,
    });
  });
  it("the year so far ends with the last month that is over", () => {
    expect(periodOf("2026-12-01", "year", 4, "2026-12-01")).toMatchObject({
      from: "2026-04-01",
      to: "2026-11-01",
      before: { from: "2025-04-01", to: "2025-11-01" },
    });
    expect(periodOf("2026-10-01", "year", 4, "2026-12-01").to).toBe("2026-10-01");
    // The first month of the year has nothing before it: it is shown, and not judged.
    expect(periodOf("2026-12-01", "year", 12, "2026-12-01")).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-01",
    });
    expect(periodOf("2026-12-01", "month", 4, "2026-12-01").to).toBe("2026-12-01");
  });
});

describe("wages against the budget", () => {
  const planned = view(KITCHEN);
  const change = (line: string, by: number) =>
    view(KITCHEN.map((r) => (r.line === line ? { ...r, amountPence: r.amountPence! + by } : r)));
  it("over budget only when the amount is; a higher share because sales fell has its own word", () => {
    expect(placeStatus(change("wages", 400_000), planned, false)).toBe("wages_high");
    expect(placeStatus(change("sales_food_drink", -1_000_000), planned, false)).toBe("wages_share");
    expect(placeStatus(change("wages", 1), planned, false)).not.toMatch(/wages/);
  });
});

const count = (id: "house" | "kitchen", over: Partial<KeyCounts> = {}): KeyCounts => ({
  location_id: id,
  days: 30,
  rooms_state: id === "house" ? "known" : "not_connected",
  rooms_available: id === "house" ? 1_200 : null,
  rooms_sold: id === "house" ? 840 : null,
  rooms_missing: id === "house" ? 0 : null,
  covers_state: "known",
  covers: 1_500,
  covers_missing: 0,
  hours_state: "known",
  minutes: 60_000,
  ...over,
});
const input = (rows: FinRow[], over: Partial<KeyInput> = {}): KeyInput => ({
  view: view(rows, { place: over.place ?? null }),
  rows,
  plan: null,
  drivers: [],
  counts: [count("house"), count("kitchen")],
  month: NOV,
  open: false,
  place: null,
  without: () => false,
  ...over,
});
const of = (o: KeyInput, key: KeyKey) =>
  keyFigures(o)
    .flatMap((g) => g.rows)
    .find((r) => r.key === key)!;

describe("the key figures", () => {
  it("rooms sold are rounded once", () => {
    const o = input(ALL, {
      counts: [count("house", { rooms_available: 1_160, rooms_sold: 1_084 }), count("kitchen")],
    });
    expect(of(o, "roomsSold").now.value).toBe(9_340);
    const plan = view(ALL, { place: null });
    const drivers = [
      { driver: "rooms_available", value: 40 },
      { driver: "rooms_sold_bp", value: 9_345 },
    ];
    expect(of(input(ALL, { plan, drivers }), "roomsSold").plan?.value).toBe(9_350);
  });

  it("every property is asked for the wages and stock of the part: one with them all in one sum leaves the figure out", () => {
    const pay = new Set(["wages", "employer_costs", "agency"]);
    const shared = ALL.map((r) =>
      r.locationId === "kitchen" && pay.has(r.line) ? { ...r, area: "shared" as const } : r,
    );
    expect(of(input(shared), "primeCost").now.why).toEqual({
      key: "not_split_at",
      lines: ["wages", "employer_costs"],
      places: ["kitchen"],
    });
    // The hotel has its own rooms wages, and the restaurant sells no rooms.
    expect(of(input(shared), "costPerRoom").now.value).toBe(4_166);
    expect(of(input(shared), "fbGrossProfit").now.value).toBe(7_226_375);
    const house = ALL.map((r) =>
      r.locationId === "house" && pay.has(r.line) ? { ...r, area: "shared" as const } : r,
    );
    expect(of(input(house), "costPerRoom").now.why).toMatchObject({ places: ["house"] });
    // The budget of the whole business has no properties in it: where each has its costs comes beside it.
    const plan = buildView(
      ALL.map((r) => ({ ...r, locationId: null })),
      {
        place: null,
        seesPay: true,
        inUse: () => [],
      },
    );
    const placed = new Map([
      ["house", new Map([["wages" as LineKey, new Set<Area>(["rooms", "food_drink", "shared"])]])],
      ["kitchen", new Map([["wages" as LineKey, new Set<Area>(["shared"])]])],
    ]);
    const beside = of(input(shared, { plan: { ...plan, placesOf: placed } }), "primeCost").plan;
    expect(beside?.why).toMatchObject({ key: "not_split_at", places: ["kitchen"] });
  });

  it("without any wages or stock the reason is that nothing is entered, not that it is in one sum", () => {
    const rows = ALL.filter((r) => !["wages", "stock"].includes(lineSection(r.line)));
    expect(of(input(rows), "fbGrossProfit").now.why).toEqual({
      key: "none_entered",
      lines: ["stock_food", "stock_drink"],
      places: ["house", "kitchen"],
    });
    const wages = ALL.filter((r) => lineSection(r.line) !== "wages" || r.locationId === "house");
    expect(of(input(wages), "primeCost").now.why).toEqual({
      key: "none_entered",
      lines: ["wages"],
      places: ["kitchen"],
    });
    // £0 that somebody entered, or a cost that isn't used, is an answer.
    const said = [
      ...ALL.filter((r) => lineSection(r.line) !== "stock" || r.locationId === "house"),
      row("stock_food", 0, { area: "food_drink", source: "nothing_spent" }),
    ];
    expect(of(input(said), "fbGrossProfit").now.value).toBe(7_226_375 + 1_485_000 + 445_500);
  });

  it("says which budgeted costs are not in a figure, on the page and in the file", () => {
    const o = input(without(ALL, "marketing"));
    expect(of(o, "ebitda").unentered).toEqual(["marketing"]);
    expect(of(o, "fbGrossMargin").unentered).toEqual([]);
    expect(of(o, "roomRate").unentered).toEqual([]);
    expect(of(input(without(ALL, "stock_drink")), "primeCost").unentered).toEqual(["stock_drink"]);
    const names = (id: string) => id;
    const s = keySections(t, keyFigures(o), null, names).at(-1)!;
    expect(s.rows.find((r) => r[0] === "EBITDA")!.at(-1)).toBe("Nothing entered for Marketing.");
  });

  it("the whole business's sales and profit for each room name the property without rooms", () => {
    const o = input(ALL);
    for (const key of ["trevpar", "goppar"] as const)
      expect(of(o, key).noRooms, key).toEqual(["kitchen"]);
    expect(of(o, "revpar").noRooms).toEqual([]);
    expect(of(o, "trevpar").now.value).toBe(16_710);
    const house = ALL.filter((r) => r.locationId === "house");
    expect(
      of(input(house, { place: "house", counts: [count("house")] }), "trevpar").noRooms,
    ).toEqual([]);
    const s = keySections(t, keyFigures(o), null, () => "Kitchen")[0];
    expect(s.rows.find((r) => String(r[0]).includes("TRevPAR"))!.at(-1)).toBe(
      "Kitchen has no rooms, and its sales and costs are in this figure too.",
    );
  });

  it("practice hotel data gives no room figures", () => {
    const o = input(ALL, {
      counts: [
        count("house", {
          rooms_state: "not_connected",
          rooms_available: null,
          rooms_sold: null,
          rooms_missing: null,
        }),
        count("kitchen"),
      ],
    });
    for (const key of [
      "roomsSold",
      "roomRate",
      "revpar",
      "trevpar",
      "goppar",
      "costPerRoom",
    ] as const)
      expect(of(o, key).now.why?.key, key).toBe("rooms_not_connected");
  });

  it("a credit note and a refund move the figures that they are in, on the page and in the file", () => {
    const o = input([
      ...ALL,
      row("stock_food", -100_000, { area: "food_drink" }),
      row("sales_food_drink", -200_000, { area: "food_drink" }),
    ]);
    expect(of(o, "fbGrossProfit").now.value).toBe(7_226_375 + 100_000 - 200_000);
    expect(of(o, "ebitda").now.value).toBe(3_823_090 + 100_000 - 200_000);
    const file = keySections(t, keyFigures(o), null, (id) => id).flatMap((x) => x.rows);
    expect(JSON.stringify(file)).toContain("37,230.90");
    // More given back than sold: no share of sales, and still no made-up number.
    const back = input([row("sales_food_drink", -200_000, { area: "food_drink" })]);
    expect(of(back, "ebitdaMargin").now.value ?? null).toBeNull();
  });

  it("without pay access no touched figure gives wages away, also with costs not entered", () => {
    const hide = (r: FinRow): FinRow =>
      ["wages", "employer_costs"].includes(r.line)
        ? { ...r, amountPence: null, status: "hidden", source: "no_pay_access" }
        : r;
    const rows = without(ALL, "marketing").map(hide);
    const o = input(rows, { view: view(rows, { place: null, seesPay: false }) });
    for (const key of ["wages", "primeCost", "ebitda", "ebitdaMargin", "goppar"] as const) {
      const r = of(o, key);
      expect(r.now.value ?? null, key).toBeNull();
    }
  });
});
