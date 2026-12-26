import { daysIn } from "./budget";
import { findRow, misplaced, type Cell, type PlView } from "./profit-loss";
import {
  lineSection,
  marginBp,
  type Area,
  type FinRow,
  type LineKey,
  type Section,
} from "./statement";

/**
 * The key figures of one month: amounts of the profit and loss as this person may see it, divided by what was counted (rooms sold,
 * covers, hours). A figure is left out, with the reason, when anything it needs is missing, hidden or not whole; it is never worked
 * out from a part. Every figure that holds pay comes from an amount that is hidden with it, so nothing here gives hidden pay away. Pure.
 */

/** One property's counts of a month, as public.fin_key_counts() returns them. */
export type KeyCounts = {
  location_id: string;
  /** Days of the month that are over. */
  days: number;
  rooms_state: string;
  rooms_to_sell: number | null;
  rooms_sold: number | null;
  rooms_missing: number | null;
  covers_state: string;
  covers: number | null;
  covers_missing: number | null;
  hours_state: string;
  minutes: number | null;
};

/** Why a figure is left out; messages: finance.key.why. */
export const WHYS = [
  "hidden",
  "missing",
  "not_matched",
  "held",
  "no_sales",
  "not_over",
  "not_begun",
  "rooms_not_connected",
  "no_rooms_to_sell",
  "rooms_missing",
  "no_rooms_sold",
  "not_takings",
  "no_covers",
  "covers_missing",
  "not_split",
  "not_clocked",
  "no_hours",
  "no_margin",
  "not_set",
  "not_alike",
] as const;
export type Why = {
  key: (typeof WHYS)[number];
  lines?: LineKey[];
  /** Property ids. */
  places?: string[];
  days?: number;
};
export type Value = { value: number; why?: undefined } | { value: null; why: Why };

/** In the order of the page; `unit`: pence, hundredths of a per cent, or a number. */
export const KEY_FIGURES = {
  rooms: {
    roomsSold: "bp",
    roomRate: "pence",
    revpar: "pence",
    trevpar: "pence",
    goppar: "pence",
    costPerRoom: "pence",
  },
  food_drink: {
    covers: "count",
    spendPerHead: "pence",
    fbGrossProfit: "pence",
    fbGrossMargin: "bp",
    primeCost: "bp",
  },
  business: {
    wages: "bp",
    salesPerHour: "pence",
    gop: "pence",
    gopMargin: "bp",
    ebitda: "pence",
    ebitdaMargin: "bp",
    netProfit: "pence",
    netMargin: "bp",
    breakEven: "pence",
  },
} as const;
export type KeyGroup = keyof typeof KEY_FIGURES;
export type KeyKey = { [G in KeyGroup]: keyof (typeof KEY_FIGURES)[G] }[KeyGroup];
export type Unit = "bp" | "pence" | "count";
export type KeyRow = {
  key: KeyKey;
  unit: Unit;
  now: Value;
  /** null: no approved budget has this month. */
  plan: Value | null;
};

/** The figures that hold pay: with hidden pay none of them has a value. */
export const HOLD_PAY: ReadonlySet<KeyKey> = new Set<KeyKey>([
  "goppar",
  "costPerRoom",
  "primeCost",
  "wages",
  "salesPerHour",
  "gop",
  "gopMargin",
  "ebitda",
  "ebitdaMargin",
  "netProfit",
  "netMargin",
  "breakEven",
]);

/** `value` is `sum` ÷ 1 or ÷ 10,000 rooms, so that a budget's share of rooms sold is not rounded to whole rooms first. */
type Count = { value: number; per: number } | { value: null; why: Why };
type Counts = { sold: Count; available: Count; covers: Count; minutes: Count };

const out = (key: Why["key"], more: Omit<Why, "key"> = {}): { value: null; why: Why } => ({
  value: null,
  why: { key, ...more },
});
/** Half away from zero, like every other amount. */
const round = (n: number) => (n < 0 ? -Math.round(-n) : Math.round(n)) || 0;

function amount(c: Cell | undefined): Value {
  if (!c) return out("missing");
  if (c.word === "hidden") return out("hidden");
  if (c.missing.length) return out("missing", { lines: c.missing });
  if (c.pence === null) return out(c.word === "held_by_business" ? "held" : "missing");
  return { value: c.pence };
}
const share = (c: Cell | undefined): Value => {
  const a = amount(c);
  if (a.value === null) return a;
  if (c!.margin === "known") return { value: c!.marginBp! };
  return out(c!.margin === "no_sales" ? "no_sales" : "not_matched");
};
const over = (a: Value, n: Count, none: Why["key"], scale = 1): Value =>
  a.value === null
    ? a
    : n.value === null
      ? n
      : n.value === 0
        ? out(none)
        : { value: round((a.value * n.per * scale) / n.value) };

function figures(v: PlView, n: Counts): Record<KeyKey, Value> {
  const get = (key: string) => findRow(v, key)?.cell;
  const sales = get("sales");
  const matched = !findRow(v, "accounts_not_matched");
  const terms = (key: string) => {
    const row = findRow(v, key);
    return (of: string) => row?.terms?.find((x) => x.key === of)?.cell;
  };
  const gopTerm = terms("gop");
  const known = (c: Cell | undefined): Value => {
    const a = amount(c);
    return a.value !== null && !matched ? out("not_matched") : a;
  };
  const hiddenPay = gopTerm("wages")?.word === "hidden";
  const held = (lines: LineKey[]) => v.statement.heldByBusiness.filter((k) => lines.includes(k));
  /**
   * One part of the business. A cost counts only when it is recorded for the part itself: stock or wages that the records have in
   * one sum for several parts would make the part look cheap.
   */
  const part = (key: "rooms" | "food_drink") => {
    const of = terms(key);
    const cost = (term: "stock" | "wages" | "direct", lines: LineKey[]): Value => {
      if (term === "wages" && hiddenPay) return out("hidden");
      const a = known(of(term));
      if (a.value === null) return a;
      if (held(lines).length) return out("held", { lines: held(lines) });
      const has = (k: LineKey, area: Area) => v.places.get(k)?.has(area) ?? false;
      const elsewhere =
        term === "direct"
          ? lines.filter((k) => has(k, "shared") && !has(k, key))
          : lines.some((k) => has(k, key))
            ? term === "stock"
              ? lines.filter((k) => has(k, "shared"))
              : []
            : lines.slice(0, 1);
      return elsewhere.length ? out("not_split", { lines: elsewhere }) : a;
    };
    return { sales: known(of("sales")), cost };
  };
  const less = (...list: Value[]): Value => {
    const open = list.find((x) => x.value === null);
    return open ?? { value: list.reduce((sum, x, i) => (i ? sum - x.value! : x.value!), 0) };
  };
  const plus = (...list: Value[]): Value => {
    const open = list.find((x) => x.value === null);
    return open ?? { value: list.reduce((sum, x) => sum + x.value!, 0) };
  };
  const ofSales = (a: Value, s: Value): Value => {
    if (a.value === null) return a;
    if (s.value === null) return s;
    const bp = marginBp(a.value, s.value);
    return bp === null ? out("no_sales") : { value: bp };
  };

  const PAY: LineKey[] = ["wages", "employer_costs", "agency"];
  const rooms = part("rooms");
  const roomCosts = plus(
    rooms.cost("wages", PAY),
    rooms.cost("direct", ["laundry", "guest_supplies", "commissions"]),
  );
  const food = part("food_drink");
  const foodStock = food.cost("stock", ["stock_food", "stock_drink"]);
  const foodProfit = less(food.sales, foodStock);
  const prime = plus(foodStock, food.cost("wages", PAY));

  // What changes with sales is stock and the costs of the parts; everything else down to EBITDA has to be earned first.
  const total = known(sales);
  const earned = less(total, known(terms("grossProfit")("stock")), known(gopTerm("direct")));
  const ebitda = amount(get("ebitda"));
  const toEarn = less(earned, ebitda);
  const breakEven = (): Value => {
    if (toEarn.value === null) return toEarn;
    if (v.statement.heldByBusiness.length)
      return out("held", { lines: v.statement.heldByBusiness as LineKey[] });
    if (earned.value! <= 0) return out("no_margin");
    return { value: round((Math.max(0, toEarn.value) / earned.value!) * total.value!) };
  };
  const occupancy = (): Value => {
    if (n.available.value === null) return n.available;
    if (n.sold.value === null) return n.sold;
    return n.available.value === 0
      ? out("no_rooms_to_sell")
      : {
          value: round(
            (n.sold.value * 10_000) / n.sold.per / (n.available.value / n.available.per),
          ),
        };
  };
  const wages = share(gopTerm("wages"));

  return {
    roomsSold: occupancy(),
    roomRate: over(rooms.sales, n.sold, "no_rooms_sold"),
    revpar: over(rooms.sales, n.available, "no_rooms_to_sell"),
    trevpar: over(total, n.available, "no_rooms_to_sell"),
    goppar: over(amount(get("gop")), n.available, "no_rooms_to_sell"),
    costPerRoom: over(roomCosts, n.sold, "no_rooms_sold"),
    covers: n.covers.value === null ? n.covers : { value: n.covers.value },
    spendPerHead: over(food.sales, n.covers, "no_covers"),
    fbGrossProfit: foodProfit,
    fbGrossMargin: ofSales(foodProfit, food.sales),
    primeCost: ofSales(prime, food.sales),
    wages,
    // Hours beside a hidden wage bill are one step from it, so they go with it.
    salesPerHour: wages.why?.key === "hidden" ? wages : over(total, n.minutes, "no_hours", 60),
    gop: amount(get("gop")),
    gopMargin: share(get("gop")),
    ebitda,
    ebitdaMargin: share(get("ebitda")),
    netProfit: amount(get("netProfit")),
    netMargin: share(get("netProfit")),
    breakEven: breakEven(),
  };
}

/** What is left of the sales of food and drink after its own stock, in hundredths of a per cent. */
export function foodMargin(view: PlView, plan: PlView | null): { now: Value; plan: Value | null } {
  const none = out("not_set");
  const of = (v: PlView) =>
    figures(v, { sold: none, available: none, covers: none, minutes: none }).fbGrossMargin;
  return {
    now: of(view),
    plan: plan && (alike(view, plan, "fbGrossMargin") ? of(plan) : out("not_alike")),
  };
}

/** The money needs a whole month beside it: rent is there on the first day, and the nights are not. */
const MONEY_BY_COUNT: ReadonlySet<KeyKey> = new Set<KeyKey>([
  "roomRate",
  "revpar",
  "trevpar",
  "goppar",
  "costPerRoom",
  "spendPerHead",
  "salesPerHour",
  "breakEven",
]);

/** The figures of one part of the business, and the costs that they hold. */
const ABOUT: Partial<Record<KeyKey, { part: "rooms" | "food_drink"; of: Section[] }>> = {
  costPerRoom: { part: "rooms", of: ["wages", "direct"] },
  fbGrossProfit: { part: "food_drink", of: ["stock"] },
  fbGrossMargin: { part: "food_drink", of: ["stock"] },
  primeCost: { part: "food_drink", of: ["stock", "wages"] },
};

/** Not beside a budget that has the same costs in another part of the business. */
function alike(view: PlView, plan: PlView, key: KeyKey) {
  const about = ABOUT[key];
  if (!about) return true;
  const lines = misplaced(view, plan, { key: about.part, kind: "profit" });
  return !lines.some((l) => about.of.includes(lineSection(l)));
}

export type KeyInput = {
  view: PlView;
  rows: FinRow[];
  plan: PlView | null;
  /** The budget's rooms and covers of the month, from public.fin_budget_rows(). */
  drivers: { driver: string; value: number }[];
  counts: KeyCounts[];
  /** The month on show. */
  month: string;
  /** Not over yet. */
  open: boolean;
  /** null: the whole business. */
  place: string | null;
  /** Properties that the set-up says have no such sales. */
  without: (place: string, line: "sales_rooms" | "sales_food_drink") => boolean;
};

export function keyFigures(o: KeyInput): { group: KeyGroup; rows: KeyRow[] }[] {
  /** The properties whose counts belong to these sales. Accounts of the whole business don't say which, so all that sell it. */
  const sellers = (line: "sales_rooms" | "sales_food_drink") => {
    const by = o.rows.filter((r) => r.line === line && r.locationId !== null);
    if (!by.length && o.rows.some((r) => r.line === line))
      return o.counts.filter((c) => !o.without(c.location_id, line));
    return o.counts.filter((c) =>
      by.some((r) => r.locationId === c.location_id && r.amountPence !== 0),
    );
  };
  const places = (list: KeyCounts[]) => ({ places: list.map((c) => c.location_id) });
  const count = (
    list: KeyCounts[],
    no: [(c: KeyCounts) => boolean, Why["key"]][],
    gaps: (c: KeyCounts) => number,
    lost: Why["key"],
    value: (c: KeyCounts) => number,
  ): Count => {
    for (const [test, key] of no) {
      const open = list.filter(test);
      if (open.length) return out(key, places(open));
    }
    if (list.some((c) => c.days === 0)) return out("not_begun");
    const short = list.filter((c) => gaps(c) > 0);
    if (short.length)
      return out(lost, { ...places(short), days: short.reduce((n, c) => n + gaps(c), 0) });
    return { value: list.reduce((n, c) => n + value(c), 0), per: 1 };
  };
  const withRooms = sellers("sales_rooms");
  const withFood = sellers("sales_food_drink");
  const rooms = (value: (c: KeyCounts) => number) =>
    count(
      withRooms,
      [
        [(c) => c.rooms_state === "not_connected", "rooms_not_connected"],
        [(c) => c.rooms_state === "no_rooms_to_sell", "no_rooms_to_sell"],
      ],
      (c) => c.rooms_missing ?? 0,
      "rooms_missing",
      value,
    );
  const minutes = count(
    o.counts,
    [
      [(c) => c.hours_state === "hidden", "hidden"],
      [(c) => c.hours_state === "not_clocked", "not_clocked"],
    ],
    () => 0,
    "no_hours",
    (c) => c.minutes ?? 0,
  );
  const now = figures(o.view, {
    sold: rooms((c) => c.rooms_sold ?? 0),
    available: rooms((c) => (c.rooms_to_sell ?? 0) * c.days),
    covers: count(
      withFood,
      [
        [(c) => c.covers_state === "not_takings", "not_takings"],
        [(c) => c.covers_state === "none", "no_covers"],
      ],
      (c) => c.covers_missing ?? 0,
      "covers_missing",
      (c) => c.covers ?? 0,
    ),
    minutes: minutes.value === 0 ? out("no_hours") : minutes,
  });
  const driver = (key: string) => o.drivers.find((d) => d.driver === key)?.value ?? null;
  const [toSell, soldBp, covers] = ["rooms_available", "rooms_sold_bp", "covers"].map(driver);
  const nights = toSell === null ? null : toSell * daysIn(o.month);
  const plan =
    o.plan &&
    figures(o.plan, {
      sold:
        nights === null || soldBp === null
          ? out("not_set")
          : { value: nights * soldBp, per: 10_000 },
      available: nights === null ? out("not_set") : { value: nights, per: 1 },
      covers: covers === null ? out("not_set") : { value: covers, per: 1 },
      minutes: out("not_set"),
    });
  return (Object.keys(KEY_FIGURES) as KeyGroup[])
    .filter((g) => (g === "rooms" ? withRooms.length : g === "food_drink" ? withFood.length : true))
    .map((group) => ({
      group,
      rows: (Object.entries(KEY_FIGURES[group]) as [KeyKey, Unit][])
        // The company's tax belongs to no property.
        .filter(([key]) => o.place === null || (key !== "netProfit" && key !== "netMargin"))
        .map(([key, unit]) => {
          const value = now[key];
          return {
            key,
            unit,
            now:
              o.open && MONEY_BY_COUNT.has(key) && value.why?.key !== "hidden"
                ? out("not_over")
                : value,
            plan: plan && (alike(o.view, o.plan!, key) ? plan[key] : out("not_alike")),
          };
        }),
    }));
}
