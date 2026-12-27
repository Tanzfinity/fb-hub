import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { grossProfit, type StockLine, type WorkedPlace } from "./gross-profit";
import { answerOf, figuresOf, grossRows, trendOf, trustOf, type GrossAbout } from "./gross-words";
import type { Say } from "./pl-words";

const t = createTranslator({
  locale: "en-GB",
  messages,
  namespace: "finance",
}) as unknown as Say;

const food: StockLine = {
  start_pence: 980_000,
  start_state: "counted",
  start_on: "2026-11-01",
  start_alone: false,
  bought_pence: 3_300_000,
  returned_pence: 40_000,
  moved_pence: 0,
  end_pence: 840_000,
  end_state: "counted",
  end_on: "2026-11-30",
  end_alone: false,
  used_pence: 3_400_000,
  status: "ok",
  source: "stock_counted",
  costs_missing: false,
  below: false,
  waste_pence: 0,
  given_pence: 0,
};
const drink: StockLine = {
  ...food,
  start_pence: 1_380_000,
  bought_pence: 1_520_000,
  returned_pence: 0,
  end_pence: 1_350_000,
  used_pence: 1_550_000,
};
const estimate = {
  end_pence: null,
  end_state: "no_count",
  end_on: null,
  status: "estimate",
  source: "stock",
} as const;
const worked = (
  lines: { food?: Partial<StockLine>; drink?: Partial<StockLine> } = {},
  over: Partial<WorkedPlace> = {},
) => {
  const [f, d] = [
    { ...food, ...lines.food },
    { ...drink, ...lines.drink },
  ];
  return grossProfit({
    month: "2026-11-01",
    properties: [
      {
        location_id: "house",
        locked: false,
        late: [],
        owner: "stock",
        counts: true,
        types: false,
        lines: { stock_food: f, stock_drink: d },
        split: { food_pence: 11_800_000, drink_pence: 6_200_000, from: "days" },
        rows: [
          {
            line: "sales_food_drink",
            area: "food_drink",
            amount_pence: 18_000_000,
            status: "ok",
            source: "takings",
          },
          ...[["stock_food", f] as const, ["stock_drink", d] as const].map(([line, l]) => ({
            line,
            area: "food_drink",
            amount_pence: l.used_pence,
            status: l.status,
            source: l.source,
          })),
        ],
        ...over,
      },
    ],
  });
};
const about: GrossAbout = { nameOf: () => "Oakmere House", several: false, before: null };
const table = (g: ReturnType<typeof worked>) =>
  Object.fromEntries(grossRows(t, g).map((r) => [r.key, r.cells.map((c) => c.value)]));

describe("the table of the gross profit", () => {
  it("is the drawing's", () => {
    expect(table(worked())).toEqual({
      sales: ["£118,000", "£62,000", "£180,000"],
      start: ["£9,800", "£13,800", "£23,600"],
      bought: ["£33,000", "£15,200", "£48,200"],
      returned: ["−£400", "£0", "−£400"],
      end: ["−£8,400", "−£13,500", "−£21,900"],
      used: ["£34,000", "£15,500", "£49,500"],
      profit: ["£84,000", "£46,500", "£130,500"],
      margin: ["71.2%", "75.0%", "72.5%"],
    });
  });

  it("says in words what isn't known, never £0 or 0%", () => {
    const rows = table(worked({ drink: { ...estimate, used_pence: 1_520_000 } }, { split: null }));
    expect(rows.sales).toEqual(["Not split", "Not split", "£180,000"]);
    expect(rows.margin.slice(0, 2)).toEqual(["Not known", "Not known"]);
    expect(rows.end).toEqual(["−£8,400", "Not counted", "−£8,400"]);
  });

  it("a start and an end that aren't of everything say so", () => {
    const notes = (g: ReturnType<typeof worked>) =>
      grossRows(t, g).flatMap((r) => (r.note ? [[r.key, r.note]] : []));
    expect(notes(worked())).toEqual([]);
    expect(notes(worked({ drink: { ...estimate, used_pence: 1_520_000 } }))).toEqual([
      ["start", "Only what was counted at both ends"],
      ["end", "Only what was counted at both ends"],
    ]);
  });

  it("the row of what was used says when it is an estimate", () => {
    const name = (g: ReturnType<typeof worked>) =>
      grossRows(t, g).find((r) => r.key === "used")!.name;
    expect(name(worked())).toBe("Stock used");
    expect(name(worked({ drink: { ...estimate, used_pence: 1_520_000 } }))).toBe(
      "Stock used, estimate",
    );
  });
});

describe("the four figures at the top", () => {
  const plan = { value: 7_280 };
  it("carry the word, the budget and what changed in stock", () => {
    expect(figuresOf(t, worked(), plan).map((f) => [f.label, f.value, f.note])).toEqual([
      ["Food and drink gross profit", "£130,500", "Counted. 72.5% of sales. Budget 72.8%"],
      ["Food margin", "71.2%", "£34,000 of food used"],
      ["Drink margin", "75.0%", "£15,500 of drink used"],
      ["Stock at the end", "£21,900", "£1,700 less than at the start"],
    ]);
  });
  it("without the split there are three, and an estimate says so", () => {
    const g = worked({ drink: { ...estimate, used_pence: 1_520_000 } }, { split: null });
    const figures = figuresOf(t, g, null);
    expect(figures.map((f) => f.label)).toEqual([
      "Food and drink gross profit",
      "Stock used, estimate",
      "Stock at the end",
    ]);
    expect(figures[0].note).toMatch(/^Estimate\. /);
    expect(figures[2].value).toBe("Not counted");
  });
});

describe("can I trust this figure?", () => {
  const say = (g: ReturnType<typeof worked>, over: Partial<GrossAbout> = {}) =>
    trustOf(t, g, { ...about, ...over }).map((r) => [r.title, r.meta, r.word]);
  it("counted, with the month before beside it", () => {
    const before = worked({
      food: { ...estimate, start_state: "no_count", start_pence: null, used_pence: 3_260_000 },
      drink: { ...estimate, used_pence: 1_520_000 },
    });
    expect(say(worked(), { before: { ...before, month: "2026-10-01" } })).toEqual([
      ["Counted at the start and the end", "Full counts, signed off", "Counted"],
      ["October 2026", "No count on 30/09/2026, so it is what was bought", "Estimate"],
      ["Every item has a cost", "If one had none, the month would be an estimate", "Yes"],
    ]);
  });
  it("says who signed alone, and that values were typed", () => {
    expect(say(worked({ food: { end_alone: true } }))[0][1]).toBe(
      "Signed off by the person who counted",
    );
    const typed = { start_state: "typed", end_state: "typed" } as const;
    expect(say(worked({ food: typed, drink: typed }, { counts: false, owner: "bills" }))).toEqual([
      ["Counted at the start and the end", "Values that your team typed", "Counted"],
    ]);
  });
  it("names what stopped it, at which end and for what", () => {
    const g = worked({
      food: { ...estimate, end_state: "left_out", used_pence: 3_260_000 },
      drink: { ...estimate, end_state: "not_signed", used_pence: 1_520_000 },
    });
    expect(say(g).slice(0, 2)).toEqual([
      ["Food at the end", "Items were left out of the count of 30/11/2026", "Estimate"],
      ["Drink at the end", "The count of 30/11/2026 isn’t signed off", "Estimate"],
    ]);
  });
  it("bills have no costs of items to ask about", () => {
    expect(say(worked({}, { owner: "bills" })).map((r) => r[0])).not.toContain(
      "Every item has a cost",
    );
  });
  it("a cost that is missing, and more left than there was, are said", () => {
    const words = say(
      worked({
        food: { costs_missing: true, status: "estimate", source: "stock_some_costs_missing" },
        drink: { below: true, status: "estimate", source: "stock" },
      }),
    );
    expect(words).toContainEqual([
      "Every item has a cost",
      "Food was delivered without a cost",
      "No",
    ]);
    expect(words).toContainEqual([
      "More was left than there was to use",
      "Drink. A delivery may be missing",
      "Estimate",
    ]);
  });
});

describe("the last months", () => {
  const months = (before: ReturnType<typeof worked>) =>
    trendOf(t, [
      { month: "2026-10-01", g: { ...before, month: "2026-10-01" } },
      { month: "2026-11-01", g: worked() },
    ]);
  it("shows the food margin when every month has one, and says which is an estimate", () => {
    const before = worked({ food: { ...estimate, used_pence: 3_260_000 } });
    expect(months(before)).toMatchObject({
      title: "Food margin",
      rows: [
        { name: "October 2026, estimate", value: "72.4%" },
        { name: "November 2026", value: "71.2%" },
      ],
    });
  });
  it("shows both together when a month has no split of its sales", () => {
    expect(months(worked({}, { split: null }))).toMatchObject({
      title: "Gross profit margin",
      rows: [{ value: "72.5%" }, { value: "72.5%" }],
    });
  });
});

describe("what the review asked to be said", () => {
  const added = {
    status: "estimate",
    source: "stock_added",
    added_pence: 50_000,
    items_added: true,
    by_counts: true,
    used_pence: 3_450_000,
  } as const;
  it("an item added without a delivery has its own row, and says why the month is an estimate", () => {
    const g = worked({ food: added });
    const row = grossRows(t, g).find((r) => r.key === "added")!;
    // Everything was counted at both ends, so no row is of a part.
    expect(grossRows(t, g).flatMap((r) => r.note ?? [])).toEqual([]);
    expect([row.name, ...row.cells.map((c) => c.value)]).toEqual([
      "Added without a delivery",
      "£500",
      "£0",
      "£500",
    ]);
    expect(trustOf(t, g, about).find((r) => r.key.startsWith("added"))).toMatchObject({
      title: "Added in Stock without a delivery",
      meta: "Food. It is in the stock used, and no delivery says where it came from",
      word: "Estimate",
    });
    expect(answerOf(t, g, { open: false })).toBe(
      "This is an estimate: stock was counted, but something was added in Stock without a delivery.",
    );
    expect(figuresOf(t, g, null)[1].note).toBe("Estimate. £34,500 of food used");
  });
  it("beside bills it is not added, and still said", () => {
    const g = worked(
      { food: { ...added, source: "bills_added", added_pence: 0, used_pence: 3_400_000 } },
      { owner: "bills" },
    );
    expect(grossRows(t, g).some((r) => r.key === "added")).toBe(false);
    expect(trustOf(t, g, about).find((r) => r.key.startsWith("added"))?.meta).toBe(
      "Food. The bill has it already, so it isn’t added again",
    );
  });
  it("says which kind of goods had no cost", () => {
    const g = worked({
      food: {
        status: "estimate",
        source: "stock_some_costs_missing",
        costs_missing: true,
        no_cost: ["returned", "moved"],
        by_counts: false,
      },
    });
    expect(trustOf(t, g, about).find((r) => r.key === "costs")).toMatchObject({
      meta: "Food was sent back without a cost. Food was moved without a cost",
      word: "No",
    });
    expect(answerOf(t, g, { open: false })).toBe(
      "This is an estimate: something in November 2026 has no cost.",
    );
    // It was counted, so "Not counted" would be untrue.
    expect(
      grossRows(t, g)
        .find((r) => r.key === "start")!
        .cells.map((c) => c.value),
    ).toEqual(["Not used", "£13,800", "£13,800"]);
  });
});
