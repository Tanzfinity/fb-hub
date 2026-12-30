import {
  isUnknown,
  marginBp,
  stockLabel,
  type FinRow,
  type LineKey,
  type StockLabel,
} from "./statement";

/**
 * How the gross profit of food and drink is worked out, from what public.fin_gross_profit() returns: stock at the start, what was
 * bought, sent back and moved, and stock at the end. The amounts are those of the profit and loss; this only says how they came
 * about. A figure that is not known is null and is never counted as £0. Pure.
 */
export const STOCK_LINES = ["stock_food", "stock_drink", "stock_other"] as const;
export type StockLineKey = (typeof STOCK_LINES)[number];
/** What is known of the stock at one end of the month; messages: finance.gross.states. */
export const END_STATES = [
  "counted",
  "typed",
  "not_over",
  "no_count",
  "not_typed",
  "not_signed",
  "left_out",
  "no_cost",
] as const;
export type EndState = (typeof END_STATES)[number];

/** The kinds of goods that can be without a cost; messages: finance.gross.trust.noCost. */
export const NO_COST = ["bought", "added", "returned", "moved"] as const;
export type NoCost = (typeof NO_COST)[number];

export type StockLine = {
  start_pence: number | null;
  start_state: EndState;
  start_on: string | null;
  start_alone: boolean;
  bought_pence: number;
  returned_pence: number;
  moved_pence: number;
  end_pence: number | null;
  end_state: EndState;
  end_on: string | null;
  end_alone: boolean;
  used_pence: number | null;
  status: "ok" | "estimate" | "missing" | "not_known" | "none";
  source: string;
  costs_missing: boolean;
  /** Which of them; left out, like those below, in a month that was closed before it was kept. */
  no_cost?: NoCost[];
  /** What was there when an item was added in Stock without a delivery. £0 beside bills, which have it already. */
  added_pence?: number;
  items_added?: boolean;
  /** Worked out from both ends, so that the parts add up to it; otherwise from what was bought. */
  by_counts?: boolean;
  below: boolean;
  waste_pence: number;
  given_pence: number;
  /** Part of what was bought: what bills changed about deliveries of a month that was closed. */
  late_bills_pence?: number;
};
export type WorkedRow = {
  line: string;
  area: string;
  amount_pence: number | null;
  status: string;
  source: string;
};
export type WorkedPlace = {
  /** null: the business itself, whose accounts are for all of it. */
  location_id: string | null;
  locked: boolean;
  rows: WorkedRow[];
  /** Deliveries written down after the month was closed. */
  late: { name: string; day: string; pence: number; line: string }[];
  /** Left out for the business itself, and for a month that was closed before stock was worked out. */
  owner?: string;
  /** Stock is on, so stock is counted there. */
  counts?: boolean;
  /** The values can be typed here. */
  types?: boolean;
  window_days?: number;
  lines?: Partial<Record<StockLineKey, StockLine>>;
  split?: { food_pence: number; drink_pence: number; from: "days" | "typed" } | null;
};
export type WorkedMonth = { month: string; properties: WorkedPlace[] };

export type ColumnKey = "food" | "drink" | "other" | "together";
export type Column = {
  key: ColumnKey;
  sales: number | null;
  /** What was counted: null where nothing of it was. */
  start: number | null;
  added: number | null;
  bought: number | null;
  returned: number | null;
  moved: number | null;
  end: number | null;
  /** Counted or typed, but not what the amount was worked out from. */
  unused: { start: boolean; end: boolean };
  used: number | null;
  profit: number | null;
  /** Hundredths of a per cent; null without sales, which is not 0%. */
  margin: number | null;
  label: "counted" | "estimate" | "accounts" | null;
  /** Why it is an estimate. */
  why: Exclude<StockLabel, "counted"> | null;
};
/** Why a line is no more than an estimate. */
export type Gap = {
  place: string | null;
  at: "start" | "end";
  state: EndState;
  lines: StockLineKey[];
};
export type GrossProfit = {
  month: string;
  label: Column["label"];
  why: Column["why"];
  /** Nothing is sold and nothing is bought. */
  nothing: boolean;
  /** Start, bought and end are known to make up the amounts. */
  workings: boolean;
  /** Food, drink, other goods when there are any, and together. */
  columns: Column[];
  gaps: Gap[];
  /** More was left than there was to use: a delivery may be missing. */
  below: { place: string | null; line: StockLineKey }[];
  costsMissing: { place: string | null; line: StockLineKey; kinds: NoCost[] }[];
  /** An item was added in Stock without a delivery. */
  added: { place: string | null; line: StockLineKey; inBill: boolean }[];
  /** In what was bought: bills of deliveries from a month that was closed. */
  lateBills: number;
  /** Nothing says how much of these was used. */
  unknown: StockLineKey[];
  alone: boolean;
  typed: boolean;
  /** When stock was counted, where every count was on the same day. */
  dates: { start: string | null; end: string | null };
  atStart: number | null;
  atEnd: number | null;
  waste: { food: number; drink: number; other: number; given: number };
  late: WorkedPlace["late"];
  /** Whether what is inside is known: it is recorded in Stock. */
  counts: boolean;
  /** What was bought comes from Stock, not from bills. */
  fromStock: boolean;
};

const NAMES = { stock_food: "food", stock_drink: "drink", stock_other: "other" } as const;
const known = (s: EndState) => s === "counted" || s === "typed";
const add = (list: (number | null)[]) =>
  list.some((n) => n === null) ? null : list.reduce<number>((n, x) => n + x!, 0);
const less = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);

/** Label of the rows: accounts are neither counted here nor an estimate of ours. */
function labelOf(rows: WorkedRow[]): Pick<Column, "label" | "why"> {
  const stock = stockLabel(
    rows.map((r) => ({
      amountPence: r.amount_pence,
      source: r.source,
      status: r.status as FinRow["status"],
    })),
  );
  if (stock === "counted") return { label: stock, why: null };
  if (stock) return { label: "estimate", why: stock };
  const accounts = rows.some((r) => r.amount_pence && r.source.startsWith("accounts"));
  return { label: accounts ? "accounts" : null, why: null };
}

export function grossProfit(m: WorkedMonth): GrossProfit {
  const places = m.properties.map((p) => {
    const sold = p.rows.filter((r) => r.line === "sales_food_drink");
    // The products of a spa, say, have a line of the profit and loss of their own, and no say here.
    const stock = p.rows.filter(
      (r) => r.line.startsWith("stock_") && ["food_drink", "shared"].includes(r.area),
    );
    return { p, sales: add(sold.map((r) => r.amount_pence)), sold, stock };
  });
  const sells = places.filter((x) => x.sales !== 0);
  const split =
    sells.length > 0 && sells.every((x) => x.p.split)
      ? {
          food: sells.reduce((n, x) => n + x.p.split!.food_pence, 0),
          drink: sells.reduce((n, x) => n + x.p.split!.drink_pence, 0),
        }
      : null;
  const amount = (x: (typeof places)[number], line: StockLineKey) =>
    add(
      x.stock.filter((r) => r.line === line && r.area === "food_drink").map((r) => r.amount_pence),
    );
  /** The workings of a line, when they do make up the amount of the profit and loss. */
  const working = (x: (typeof places)[number], line: StockLineKey) => {
    const l = x.p.lines?.[line];
    const accounts = x.stock.some((r) => r.line === line && r.source.startsWith("accounts"));
    return l &&
      !accounts &&
      (l.used_pence ?? null) === (l.status === "none" ? null : amount(x, line))
      ? l
      : null;
  };
  const has = (x: (typeof places)[number], line: StockLineKey) =>
    x.stock.some((r) => r.line === line && r.area === "food_drink" && r.amount_pence !== 0);
  /** Counted at one end, and nothing that says how much of it was used. */
  const isHeld = (x: (typeof places)[number], line: StockLineKey) => {
    const l = x.p.lines?.[line];
    return (
      x.stock.some((r) => r.line === line && isUnknown(r as Pick<FinRow, "status">)) ||
      Boolean(!has(x, line) && l?.status === "none" && (l.start_pence || l.end_pence))
    );
  };
  const workings =
    places.some((x) => x.p.lines) &&
    places.every((x) => STOCK_LINES.every((line) => !has(x, line) || working(x, line)));

  const column = (line: StockLineKey): Column => {
    const key = NAMES[line];
    // As in the profit and loss: what is not known is left out, and what is left is an estimate.
    const with_ = places.filter((x) => has(x, line) && !isHeld(x, line));
    const all = with_.flatMap((x) => working(x, line) ?? []);
    const counted = all.filter((l) => l.by_counts ?? l.status === "ok");
    const sales = key === "other" ? null : (split?.[key] ?? null);
    const nothing = with_.length === 0;
    const held = nothing && places.some((x) => isHeld(x, line));
    // Sold and never bought, or only held: the cost is not known, which is not £0.
    const used = held || (nothing && sales) ? null : add(with_.map((x) => amount(x, line)));
    const profit = less(sales, used);
    const of = (f: (l: StockLine) => number | null) => (workings && !held ? add(all.map(f)) : null);
    const ends = (f: (l: StockLine) => number | null) =>
      !workings || held || (all.length > 0 && !counted.length) ? null : add(counted.map(f));
    const here = places.flatMap((x) =>
      has(x, line) || isHeld(x, line) ? (working(x, line) ?? []) : [],
    );
    const unused = (at: "start" | "end") =>
      here.length > 0 && here.every((l) => known(l[`${at}_state`]));
    return {
      key,
      sales,
      unused: { start: unused("start"), end: unused("end") },
      start: ends((l) => l.start_pence),
      added: of((l) => l.added_pence ?? 0),
      bought: of((l) => l.bought_pence),
      returned: of((l) => l.returned_pence),
      moved: of((l) => l.moved_pence),
      end: ends((l) => l.end_pence),
      used,
      profit,
      margin: marginBp(profit, sales),
      ...labelOf(places.flatMap((x) => x.stock.filter((r) => r.line === line))),
    };
  };
  const lines = STOCK_LINES.map(column);
  const shown = lines.filter((c) => c.key !== "other" || places.some((x) => has(x, "stock_other")));
  const sales = add(places.map((x) => x.sales));
  // Stock in one sum for several parts of the business, or none at all where food and drink are sold, leaves it open.
  const open = places.some(
    (x) =>
      x.stock.some((r) => r.area === "shared" && r.amount_pence !== 0) ||
      (x.sales !== 0 && !x.stock.some((r) => r.area === "food_drink")),
  );
  const amounts = places.flatMap((x) =>
    STOCK_LINES.flatMap((line) => (isHeld(x, line) ? [] : [amount(x, line)])),
  );
  const nothingKnown =
    places.some((x) => x.stock.length > 0) &&
    places.every((x) => x.stock.every((r) => isUnknown(r as Pick<FinRow, "status">)));
  const used = open || nothingKnown ? null : add(amounts);
  const profit = less(sales, used);
  const sum = (k: "start" | "added" | "bought" | "returned" | "moved" | "end") => {
    const some = shown.flatMap((c) => c[k] ?? []);
    return workings && some.length ? add(some) : null;
  };
  const all = labelOf(places.flatMap((x) => x.stock));
  const partly = places.some((x) => STOCK_LINES.some((line) => isHeld(x, line)));
  const together: Column = {
    key: "together",
    sales,
    unused: {
      start: shown.some((c) => c.unused.start),
      end: shown.some((c) => c.unused.end),
    },
    start: sum("start"),
    added: sum("added"),
    bought: sum("bought"),
    returned: sum("returned"),
    moved: sum("moved"),
    end: sum("end"),
    used,
    profit,
    margin: marginBp(profit, sales),
    ...(partly && all.label === "counted" ? { label: "estimate", why: "unknown" } : all),
  };

  const inUse = places.flatMap((x) =>
    STOCK_LINES.flatMap((line) => {
      const l = has(x, line) || isHeld(x, line) ? working(x, line) : null;
      return l ? [{ place: x.p.location_id, line, l }] : [];
    }),
  );
  const gaps: Gap[] = [];
  for (const { place, line, l } of inUse)
    for (const at of ["start", "end"] as const) {
      const state = l[`${at}_state`];
      if (known(state)) continue;
      const same = gaps.find((g) => g.place === place && g.at === at && g.state === state);
      if (same) same.lines.push(line);
      else gaps.push({ place, at, state, lines: [line] });
    }
  const day = (at: "start" | "end") => {
    const days = new Set(
      inUse.map(({ l }) => (l[`${at}_state`] === "counted" ? l[`${at}_on`] : null)),
    );
    return days.size === 1 ? [...days][0] : null;
  };
  const value = (at: "start" | "end") =>
    inUse.length && inUse.every(({ l }) => known(l[`${at}_state`]))
      ? add(inUse.map(({ l }) => l[`${at}_pence`]))
      : null;
  const every = places.flatMap((x) =>
    STOCK_LINES.map((line) => ({ key: NAMES[line], l: x.p.lines?.[line] })),
  );
  const waste = (key: (typeof NAMES)[StockLineKey]) =>
    every.reduce((n, x) => n + (x.key === key ? (x.l?.waste_pence ?? 0) : 0), 0);
  return {
    month: m.month,
    label: together.label,
    why: together.why,
    nothing: places.every((x) => !x.sold.length && !x.stock.length),
    workings,
    columns: [...shown, together],
    gaps,
    below: inUse.filter((x) => x.l.below).map(({ place, line }) => ({ place, line })),
    costsMissing: inUse
      .filter((x) => x.l.costs_missing)
      .map(({ place, line, l }) => ({ place, line, kinds: l.no_cost ?? ["bought"] })),
    added: inUse
      .filter((x) => x.l.by_counts && x.l.items_added)
      .map(({ place, line, l }) => ({ place, line, inBill: !l.source.startsWith("stock") })),
    lateBills: inUse.reduce((n, { l }) => n + (l.late_bills_pence ?? 0), 0),
    unknown: STOCK_LINES.filter((line) => places.some((x) => isHeld(x, line))),
    alone: inUse.some(({ l }) => l.start_alone || l.end_alone),
    typed: inUse.some(({ l }) => l.start_state === "typed" || l.end_state === "typed"),
    dates: { start: day("start"), end: day("end") },
    atStart: value("start"),
    atEnd: value("end"),
    waste: {
      food: waste("food"),
      drink: waste("drink"),
      other: waste("other"),
      given: every.reduce((n, x) => n + (x.l?.given_pence ?? 0), 0),
    },
    late: places.flatMap((x) => x.p.late),
    counts: places.some((x) => x.p.counts),
    fromStock: places.some((x) => x.p.owner === "stock"),
  };
}

export const isStockLine = (line: LineKey | string): line is StockLineKey =>
  (STOCK_LINES as readonly string[]).includes(line);
