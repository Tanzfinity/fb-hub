import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import {
  grossProfit,
  type StockLine,
  type WorkedMonth,
  type WorkedPlace,
  type WorkedRow,
} from "./gross-profit";
import { foodMargin, keyFigures } from "./key-figures";
import { besideWords } from "./key-words";
import { expectedMonth, type SoFar } from "./month-so-far";
import { amountWords, differenceOf, rowName, rowNotes, type Say } from "./pl-words";
import { profitLossFindings, type FileInput } from "./profit-loss-file";
import { buildView, findRow } from "./profit-loss";
import { buildStatement, type FinRow } from "./statement";

const t = createTranslator({
  locale: "en-GB",
  messages,
  namespace: "finance",
}) as unknown as Say;

const NOV = "2026-11-01";
const line = (over: Partial<StockLine> = {}): StockLine => ({
  start_pence: 0,
  start_state: "counted",
  start_on: "2026-11-01",
  start_alone: false,
  bought_pence: 0,
  returned_pence: 0,
  moved_pence: 0,
  end_pence: 0,
  end_state: "counted",
  end_on: "2026-11-30",
  end_alone: false,
  used_pence: 0,
  status: "ok",
  source: "stock_counted",
  costs_missing: false,
  below: false,
  waste_pence: 0,
  given_pence: 0,
  ...over,
});
const none = line({ used_pence: null, status: "none", source: "stock" });
const sales = (pence: number | null, source = "takings"): WorkedRow => ({
  line: "sales_food_drink",
  area: "food_drink",
  amount_pence: pence,
  status: pence === null ? "missing" : "ok",
  source,
});
const used = (key: string, l: StockLine): WorkedRow => ({
  line: key,
  area: "food_drink",
  amount_pence: l.used_pence,
  status: l.status,
  source: l.source,
});

/** The approved drawing: £9,800 + £33,000 − £400 − £8,400 = £34,000 of food, £13,800 + £15,200 − £13,500 = £15,500 of drink. */
const food = line({
  start_pence: 980_000,
  bought_pence: 3_300_000,
  returned_pence: 40_000,
  end_pence: 840_000,
  used_pence: 3_400_000,
  waste_pence: 115_000,
});
const drink = line({
  start_pence: 1_380_000,
  bought_pence: 1_520_000,
  end_pence: 1_350_000,
  used_pence: 1_550_000,
  waste_pence: 24_000,
});
const place = (over: Partial<WorkedPlace> = {}, f = food, d = drink): WorkedPlace => ({
  location_id: "house",
  locked: false,
  late: [],
  rows: [sales(18_000_000), used("stock_food", f), used("stock_drink", d)],
  owner: "stock",
  counts: true,
  types: false,
  window_days: 2,
  lines: { stock_food: f, stock_drink: d, stock_other: none },
  split: { food_pence: 11_800_000, drink_pence: 6_200_000, from: "days" },
  ...over,
});
const month = (...properties: WorkedPlace[]): WorkedMonth => ({ month: NOV, properties });
const col = (m: WorkedMonth, key: "food" | "drink" | "other" | "together") =>
  grossProfit(m).columns.find((c) => c.key === key)!;

describe("the gross profit of food, drink and both together", () => {
  it("is sales less what was used, with the margin of each", () => {
    const m = month(place());
    expect(col(m, "food")).toMatchObject({ profit: 8_400_000, margin: 7_120 });
    expect(col(m, "drink")).toMatchObject({ profit: 4_650_000, margin: 7_500 });
    expect(col(m, "together")).toMatchObject({
      sales: 18_000_000,
      start: 2_360_000,
      bought: 4_820_000,
      returned: 40_000,
      end: 2_190_000,
      used: 4_950_000,
      profit: 13_050_000,
      margin: 7_250,
    });
    expect(grossProfit(m)).toMatchObject({ label: "counted", workings: true });
    expect(grossProfit(m).columns.map((c) => c.key)).toEqual(["food", "drink", "together"]);
  });

  it("without the split of sales only both together have a profit and a margin", () => {
    const m = month(place({ split: null }));
    expect(col(m, "food")).toMatchObject({
      sales: null,
      profit: null,
      margin: null,
      used: 3_400_000,
    });
    expect(col(m, "drink").margin).toBeNull();
    expect(col(m, "together")).toMatchObject({ profit: 13_050_000, margin: 7_250 });
  });

  it("without sales there is no margin, which is not 0%", () => {
    const m = month(place({ rows: [sales(0), used("stock_food", food)], split: null }));
    expect(col(m, "together")).toMatchObject({ profit: -3_400_000, margin: null });
  });

  it("an amount that is not known makes nothing £0", () => {
    const m = month(
      place({}, line({ used_pence: null, status: "missing", costs_missing: true }), drink),
    );
    expect(col(m, "food")).toMatchObject({ used: null, profit: null, margin: null });
    expect(col(m, "together")).toMatchObject({ used: null, profit: null, margin: null });
    const unsold = month(place({ rows: [sales(null), used("stock_food", food)] }));
    expect(col(unsold, "together")).toMatchObject({ sales: null, profit: null });
    expect(grossProfit(month(place({ rows: [] }))).nothing).toBe(true);
  });

  it("one line that was not counted makes the month an estimate, and the columns still add up", () => {
    const d = line({
      ...drink,
      end_pence: null,
      end_state: "no_count",
      end_on: null,
      used_pence: 1_520_000,
      status: "estimate",
      source: "stock",
    });
    const g = grossProfit(month(place({}, food, d)));
    expect(g.label).toBe("estimate");
    const [f, dr, both] = g.columns;
    expect(f.label).toBe("counted");
    expect(dr).toMatchObject({ label: "estimate", start: null, end: null, used: 1_520_000 });
    for (const c of [f, both])
      expect(c.start! + c.bought! - c.returned! + c.moved! - c.end!).toBe(c.used);
    expect(g.gaps).toEqual([
      { place: "house", at: "end", state: "no_count", lines: ["stock_drink"] },
    ]);
    // What there is at the end is only said when all of it is known.
    expect(g.atEnd).toBeNull();
  });

  it("adds properties up, and splits the sales only when every property that sells has a split", () => {
    const two = month(place(), place({ location_id: "kitchen" }));
    expect(col(two, "together")).toMatchObject({ profit: 26_100_000, margin: 7_250 });
    expect(col(two, "food").margin).toBe(7_120);
    const half = month(place(), place({ location_id: "kitchen", split: null }));
    expect(col(half, "food").margin).toBeNull();
    const shop = month(place(), place({ location_id: "gym", split: null, rows: [], lines: {} }));
    expect(col(shop, "food").margin).toBe(7_120);
    expect(grossProfit(shop).workings).toBe(true);
  });

  it("a month closed before stock was worked out, or from accounts, has a result and no workings", () => {
    const kept = place({ locked: true });
    for (const k of ["lines", "split", "owner", "counts", "types"] as const) delete kept[k];
    kept.rows = [sales(18_000_000), { ...used("stock_food", food), source: "bills" }];
    const g = grossProfit(month(kept));
    expect(g).toMatchObject({ workings: false, label: "estimate" });
    expect(g.columns.at(-1)).toMatchObject({ used: 3_400_000, profit: 14_600_000 });
    const accounts = month({
      location_id: null,
      locked: false,
      late: [],
      rows: [sales(18_000_000, "accounts"), { ...used("stock_food", food), source: "accounts" }],
    });
    expect(grossProfit(accounts)).toMatchObject({ workings: false, label: "accounts" });
  });

  it("packaging has a column only when there is some", () => {
    const other = line({ bought_pence: 50_000, end_pence: 10_000, used_pence: 40_000 });
    const p = place();
    p.rows.push(used("stock_other", other));
    p.lines!.stock_other = other;
    expect(col(month(p), "other")).toMatchObject({ used: 40_000, sales: null, margin: null });
    expect(col(month(p), "together").profit).toBe(13_010_000);
  });

  it("what another part of the business used says nothing about food and drink", () => {
    const spa = (over: Partial<WorkedRow>): WorkedRow => ({
      line: "stock_other",
      area: "spa",
      amount_pence: 300_142,
      status: "estimate",
      source: "bills",
      ...over,
    });
    for (const row of [spa({}), spa({ amount_pence: null, status: "not_known" })]) {
      const m = month(place({ rows: [...place().rows, row] }));
      expect(grossProfit(m)).toEqual(grossProfit(month(place())));
    }
    // Goods for several parts at once can hide food: that stays an estimate.
    const m = month(place({ rows: [...place().rows, spa({ area: "shared" })] }));
    expect(grossProfit(m).label).toBe("estimate");
  });

  it("says who signed alone, how much stock is left and what is inside it", () => {
    const g = grossProfit(month(place({}, { ...food, end_alone: true })));
    expect(g.alone).toBe(true);
    expect(g).toMatchObject({ atStart: 2_360_000, atEnd: 2_190_000 });
    expect(g.waste).toEqual({ food: 115_000, drink: 24_000, other: 0, given: 0 });
    expect(g.dates).toEqual({ start: "2026-11-01", end: "2026-11-30" });
  });
});

const rows = (source: string, status = "ok"): FinRow[] =>
  [
    ["sales_food_drink", 18_000_000, "takings", "ok"],
    ["stock_food", 3_400_000, source, status],
    ["stock_drink", 1_550_000, source, status],
  ].map(([l, amountPence, src, st]) => ({
    locationId: "house",
    month: NOV,
    area: "food_drink",
    line: l,
    amountPence,
    status: st,
    source: src,
  })) as FinRow[];
const view = (list: FinRow[]) =>
  buildView(list, { place: "house", seesPay: true, inUse: () => ["house"] });

describe("the word beside the gross profit wherever it is used", () => {
  const COUNTED = "Counted at the start and the end.";
  const ESTIMATE = "Estimate, from what was bought.";
  it("Profit and loss says counted or estimate, also for a month kept from before", () => {
    const notes = (list: FinRow[]) => rowNotes(t, findRow(view(list), "grossProfit")!);
    expect(notes(rows("stock_counted"))).toEqual([COUNTED]);
    expect(notes(rows("stock", "estimate"))).toEqual([ESTIMATE]);
    expect(notes(rows("bills"))).toEqual([ESTIMATE]);
    expect(notes(rows("accounts"))).toEqual([]);
    const mixed = [...rows("bills_counted").slice(0, 2), rows("bills", "estimate")[2]];
    expect(notes(mixed)).toEqual([ESTIMATE]);
  });

  it("names the lines for what they are", () => {
    const names = (list: FinRow[]) => rowName(t, findRow(view(list), "stock_food")!);
    expect([names(rows("stock_counted")), names(rows("stock", "estimate"))]).toEqual([
      "Food used",
      "Food bought",
    ]);
  });

  it("the note about purchases is for what was not counted", () => {
    const notes = (list: FinRow[]) => buildStatement(list, () => ["house"]).notes;
    expect(notes(rows("stock_counted"))).not.toContain("purchases_not_stock_used");
    expect(notes(rows("stock", "estimate"))).toContain("purchases_not_stock_used");
  });

  it("Key figures and the overview carry it", () => {
    expect(foodMargin(view(rows("stock_counted")), null)).toMatchObject({ stock: "counted" });
    expect(foodMargin(view(rows("stock", "estimate")), null)).toMatchObject({ stock: "estimate" });
    const said = (list: FinRow[]) =>
      keyFigures({
        view: view(list),
        rows: list,
        plan: null,
        drivers: [],
        counts: [
          {
            location_id: "house",
            days: 30,
            rooms_state: "not_connected",
            rooms_available: null,
            rooms_sold: null,
            rooms_missing: null,
            covers_state: "none",
            covers: null,
            covers_missing: null,
            hours_state: "known",
            minutes: 60,
          },
        ],
        month: NOV,
        open: false,
        place: "house",
        without: () => false,
      })
        .find((b) => b.group === "food_drink")!
        .rows.filter((r) => r.key.startsWith("fb"))
        .map((r) => besideWords(t, r, () => ""));
    expect(said(rows("stock_counted"))).toEqual([[COUNTED], [COUNTED]]);
    expect(said(rows("stock", "estimate"))).toEqual([[ESTIMATE], [ESTIMATE]]);
  });
});

/** Drink that was counted at one end, or moved or sent back, with none bought: public.fin_profit_and_loss() has a row that says so. */
const unknown = (list: FinRow[]): FinRow[] =>
  list.map((r) =>
    r.line === "stock_drink"
      ? { ...r, amountPence: null, status: "not_known", source: "stock" }
      : r,
  );
describe("a line of stock that is not known", () => {
  const list = unknown(rows("stock_counted"));
  const PARTLY = "Estimate, because not all of the stock used is known.";
  const row = (key: string) => findRow(view(list), key)!;
  it("Profit and loss says Not known for the line, and estimate for what is left without it", () => {
    expect(row("stock_drink").cell).toMatchObject({ pence: null, word: "not_known" });
    expect(amountWords(t, row("stock_drink").cell)).toBe("Not known");
    expect(row("grossProfit").cell).toMatchObject({ pence: 14_600_000, word: "estimate" });
    expect(rowNotes(t, row("grossProfit"))).toEqual(["Not known: Drinks used.", PARTLY]);
    expect(rowNotes(t, row("stock_food"))).toEqual(["Counted at the start and the end."]);
    expect(buildStatement(list, () => ["house"]).missing).not.toContain("stock_drink");
  });
  it("Gross profit has the same amounts and the same word", () => {
    const held = line({
      end_pence: null,
      end_state: "no_count",
      used_pence: null,
      status: "not_known",
    });
    const g = grossProfit(month(place({ split: null }, food, held)));
    expect(g.columns.at(-1)).toMatchObject({ profit: 14_600_000, label: "estimate" });
    expect(g.columns[1]).toMatchObject({ used: null, start: null, end: null });
  });
  it("Key figures and the overview say estimate too, and nothing with it in is compared with the budget", () => {
    const margin = foodMargin(view(list), view(rows("stock_counted")));
    expect(margin).toMatchObject({
      now: { value: 8_110 },
      stock: "unknown",
      unknown: ["stock_drink"],
    });
    const plan = view(rows("budget"));
    const against = (key: string) =>
      differenceOf(t, view(list), row(key).cell, plan, row(key)).words;
    expect(against("stock_food")).toBe("£0.00");
    expect(["stock_drink", "grossProfit", "ebitda"].map(against)).toEqual(
      Array(3).fill("Not compared"),
    );
  });
  it("the download names it", () => {
    const findings = profitLossFindings(t, [
      {
        name: null,
        view: view(list),
        plan: null,
        before: null,
        part: null,
      } as unknown as FileInput,
    ]);
    expect(findings.map((f) => f.text)).toContain(
      "Not known: Drinks used. The totals are without them, and nothing with them in is compared.",
    );
  });
  it("the forecast of this month takes it from the budget", () => {
    const x = expectedMonth(list, rows("budget"), {
      month: NOV,
      overTo: "2026-11-10",
      places: [],
    } as unknown as SoFar);
    expect(x.atBudget).toContain("stock_drink");
  });
});

describe("the profit and loss and the gross profit of the same month", () => {
  type P = {
    id: string | null;
    sales: number | null;
    food: number | null;
    drink: number | null;
    source?: string;
  };
  const both = (list: P[]) => {
    const made = list.map((p) => {
      const at = (key: string, n: number | null, status: string) => ({
        line: key,
        area: "food_drink",
        amount_pence: n,
        status,
        source: p.source ?? (key === "sales_food_drink" ? "typed" : "bills"),
      });
      return {
        location_id: p.id,
        locked: false,
        late: [],
        rows: [
          at("sales_food_drink", p.sales, p.sales === null ? "missing" : "ok"),
          at("stock_food", p.food, "ok"),
          at("stock_drink", p.drink, p.drink === null ? "not_known" : "ok"),
        ],
      } satisfies WorkedPlace;
    });
    const list2 = made.flatMap((p) =>
      p.rows.map((r) => ({
        locationId: p.location_id,
        month: NOV,
        area: r.area,
        line: r.line,
        amountPence: r.amount_pence,
        status: r.status,
        source: r.source,
      })),
    ) as FinRow[];
    const v = buildView(list2, { place: null, seesPay: true, inUse: () => [] });
    const terms = v.parts.find((r) => r.key === "food_drink")!.terms!;
    const of = (key: string) => terms.find((x) => x.key === key)!.cell.pence;
    const [sales, stock] = [of("sales"), of("stock")];
    const g = grossProfit(month(...made)).columns.at(-1)!;
    return {
      pl: { sales, used: stock, profit: sales === null || stock === null ? null : sales - stock },
      gross: { sales: g.sales, used: g.used, profit: g.profit },
      margin: foodMargin(v, null).now.value,
      g,
    };
  };
  const house = { id: "house", sales: 100_000, food: 20_000, drink: 10_000 };
  it.each<[string, P[], number | null]>([
    ["two properties", [house, { ...house, id: "bar" }], 140_000],
    ["one without a figure of its sales", [house, { ...house, id: "bar", sales: null }], null],
    ["one whose drink is not known", [house, { ...house, id: "bar", drink: null }], 150_000],
    ["one whose drink is not known, alone", [{ ...house, drink: null }], 80_000],

    ["the accounts of the business", [{ ...house, id: null, source: "accounts" }], 70_000],
  ])("agree: %s", (_, list, profit) => {
    const x = both(list);
    expect(x.gross).toEqual(x.pl);
    expect(x.gross.profit).toBe(profit);
    expect(x.g.margin).toBe(x.margin);
  });
});

describe("something was added in Stock without a delivery", () => {
  const added = line({
    ...food,
    status: "estimate",
    source: "stock_added",
    added_pence: 50_000,
    items_added: true,
    by_counts: true,
    used_pence: 3_450_000,
  });
  it("has a row of its own, and the column still adds up", () => {
    const g = grossProfit(month(place({}, added)));
    expect(g).toMatchObject({ label: "estimate", why: "added" });
    const [f] = g.columns;
    expect(f).toMatchObject({ label: "estimate", added: 50_000, start: 980_000, end: 840_000 });
    expect(f.start! + f.added! + f.bought! - f.returned! + f.moved! - f.end!).toBe(f.used);
  });
  it("says how much of it bills changed about a month that was closed", () => {
    expect(grossProfit(month(place({}, added))).lateBills).toBe(0);
    const late = line({ ...food, late_bills_pence: 640 });
    expect(grossProfit(month(place({}, late))).lateBills).toBe(640);
  });
  it("Profit and loss calls it used, and an estimate for that reason", () => {
    const list = rows("stock_added", "estimate");
    const gross = findRow(view(list), "grossProfit")!;
    expect(rowName(t, findRow(view(list), "stock_food")!)).toBe("Food used");
    expect(rowNotes(t, gross)).toEqual([
      "Estimate, because something was added in Stock without a delivery.",
    ]);
    expect(buildStatement(list, () => ["house"]).notes).not.toContain("purchases_not_stock_used");
  });
});

describe("drink is in stock and none was bought in a month that isn't over", () => {
  it("is not known, and never £0", () => {
    const over = { status: "estimate", source: "stock", end_state: "not_over" } as const;
    const bought = line({ ...food, ...over, end_pence: null, used_pence: 3_260_000 });
    const held = line({
      ...over,
      start_pence: 1_350_000,
      end_pence: null,
      status: "not_known",
      used_pence: null,
    });
    const g = grossProfit({
      month: NOV,
      properties: [
        {
          location_id: "house",
          locked: false,
          rows: [sales(18_000_000), used("stock_food", bought), used("stock_drink", held)],
          late: [],
          owner: "stock",
          counts: true,
          lines: { stock_food: bought, stock_drink: held, stock_other: none },
          split: null,
        },
      ],
    });
    expect(g.columns.find((c) => c.key === "drink")).toMatchObject({
      start: null,
      end: null,
      used: null,
    });
    expect(g.columns.at(-1)).toMatchObject({ start: null, end: null, used: 3_260_000 });
  });
  it("a month with food counted is an estimate while drink was counted only at the start", () => {
    const held = line({
      start_pence: 1_350_000,
      end_pence: null,
      end_state: "no_count",
      end_on: null,
      status: "not_known",
      used_pence: null,
    });
    const g = grossProfit({
      month: NOV,
      properties: [
        {
          location_id: "house",
          locked: false,
          rows: [sales(18_000_000), used("stock_food", food), used("stock_drink", held)],
          late: [],
          owner: "stock",
          counts: true,
          lines: { stock_food: food, stock_drink: held, stock_other: none },
          split: null,
        },
      ],
    });
    expect(g.label).toBe("estimate");
    expect(g.gaps).toEqual([
      { place: "house", at: "end", state: "no_count", lines: ["stock_drink"] },
    ]);
    expect(g.atEnd).toBeNull();
  });
});
