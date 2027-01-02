import { daysIn } from "./budget";
import { findRow, misplaced, type Cell, type PlView } from "./profit-loss";
import {
  LINE_KEYS,
  lineSection,
  marginBp,
  type Area,
  type FinRow,
  type LineKey,
  type Section,
  type StockLabel,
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
  /** Rooms to sell, added up over the days that are over. */
  rooms_available: number | null;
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
  "not_known",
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
  "not_split_at",
  "none_entered",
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
  /** Budgeted costs in it that nobody entered: the figure is without them. */
  unentered: LineKey[];
  /** Lines of stock in it that are not known: the figure is without them. */
  unknown: LineKey[];
  /** Properties without rooms whose sales and costs are in a figure for each room. */
  noRooms: string[];
  /** For the figures that hold the stock of food and drink: used, as counted, or an estimate. */
  stock?: StockLabel;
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
  // Nothing entered adds nothing; the figure says which costs it is without.
  if (c.word === "not_entered") return { value: 0 };
  if (c.word === "not_known") return out("not_known", { lines: c.unknown });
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

type Part = "rooms" | "food_drink";
/** The places (null: the business itself) that have sales of a part. */
const sellersOf = (v: PlView, part: Part) =>
  new Set(
    v.kept
      .filter((r) => r.line === `sales_${part}` && !r.zero && r.status !== "not_entered")
      .map((r) => r.locationId),
  );

const GAPS = new Set(["missing", "not_connected", "choose_source"]);

/**
 * Why a cost of one part of the business can't be given. It counts only when it is recorded for the part itself, at every place that
 * sells there: stock or wages that one of them has in one sum for several parts would make the part look cheap, however well the
 * others are split. `sells`: who sells there; a budget of the whole business doesn't say it.
 */
function unsplit(
  v: PlView,
  part: Part,
  term: "stock" | "wages" | "direct",
  lines: LineKey[],
  sells: Set<string | null>,
): Value | null {
  const places = new Map<
    string | null,
    { line: LineKey; area: Area | "all"; zero: boolean; held: boolean; gap?: string }[]
  >();
  const add = (
    place: string | null,
    x: { line: LineKey; area: Area | "all"; zero: boolean; held: boolean; gap?: string },
  ) => places.set(place, [...(places.get(place) ?? []), x]);
  for (const r of v.kept)
    if (lines.includes(r.line))
      add(r.locationId, {
        ...r,
        held: r.status === "held_by_business",
        gap: GAPS.has(r.status) ? r.status : undefined,
      });
  for (const place of sellersOf(v, part)) if (!places.has(place)) places.set(place, []);
  // The budget of the whole business: where each property's own budget has its costs.
  const planned = new Set<string | null>();
  for (const [id, by] of v.placesOf)
    if (!places.has(id) && sells.has(id)) {
      planned.add(id);
      for (const line of lines)
        for (const area of by.get(line) ?? []) add(id, { line, area, zero: false, held: false });
    }
  const split = new Map<string | null, LineKey[]>();
  const none: (string | null)[] = [];
  // Without an amount there is no sum to split: these lines are what is missing.
  const gaps = new Set<LineKey>();
  let entered = true;
  const here = (place: string | null) => sells.has(place) || sellersOf(v, part).has(place);
  for (const [place, rows] of places) {
    const some = rows.filter((r) => !r.zero && !r.held);
    const at = (line: LineKey, area: string) =>
      some.some((r) => r.line === line && r.area === area);
    const has = lines.filter((k) => at(k, part));
    const shared = lines.filter((k) => at(k, "shared"));
    // Held costs are a sum at the business, which says for itself whether it is split.
    const ofBusiness = lines.some((k) => rows.some((r) => r.line === k && r.held));
    const elsewhere =
      term === "direct"
        ? shared.filter((k) => !has.includes(k))
        : term === "stock" && (has.length || !here(place))
          ? shared
          : has.length || !here(place)
            ? []
            : lines.filter((k) => some.some((r) => r.line === k));
    const sums = elsewhere.filter((k) => some.some((r) => r.line === k && !r.gap));
    if (sums.length) split.set(place, sums);
    else if (elsewhere.length) {
      for (const k of elsewhere) gaps.add(k);
      none.push(place);
      if (some.some((r) => elsewhere.includes(r.line) && r.gap && r.gap !== "missing"))
        entered = false;
    } else if (term !== "direct" && here(place) && !has.length && !planned.has(place))
      if (ofBusiness) split.set(place, lines.slice(0, 1));
      else if (!rows.length) none.push(place);
  }
  const ids = (list: Iterable<string | null>) => [...list].flatMap((id) => id ?? []);
  if (split.size) {
    const found = new Set([...split.values()].flat());
    const at = ids(split.keys());
    return out(at.length ? "not_split_at" : "not_split", {
      lines: LINE_KEYS.filter((k) => found.has(k)),
      ...(at.length ? { places: at } : {}),
    });
  }
  if (!none.length) return null;
  const at = ids(none);
  if (!entered) return out("missing", { lines: LINE_KEYS.filter((k) => gaps.has(k)) });
  const asked = gaps.size
    ? LINE_KEYS.filter((k) => gaps.has(k))
    : term === "wages"
      ? lines.slice(0, 1)
      : lines;
  return at.length
    ? out("none_entered", { lines: asked, places: at })
    : out("missing", { lines: asked });
}

type Figures = {
  values: Record<KeyKey, Value>;
  unentered: Partial<Record<KeyKey, LineKey[]>>;
  unknown: Partial<Record<KeyKey, LineKey[]>>;
  stock?: StockLabel;
};
/** The figures that hold the stock of food and drink. */
const HOLD_STOCK: ReadonlySet<KeyKey> = new Set<KeyKey>([
  "fbGrossProfit",
  "fbGrossMargin",
  "primeCost",
]);
function figures(v: PlView, n: Counts, actual: PlView = v): Figures {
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
  const part = (key: Part) => {
    const of = terms(key);
    const cost = (term: "stock" | "wages" | "direct", lines: LineKey[]): Value => {
      if (term === "wages" && hiddenPay) return out("hidden");
      const a = known(of(term));
      if (a.value === null) return a;
      if (held(lines).length) return out("held", { lines: held(lines) });
      return unsplit(v, key, term, lines, sellersOf(actual, key)) ?? a;
    };
    return { sales: known(of("sales")), cost, of };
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
      : { value: marginBp(n.sold.value * n.available.per, n.available.value * n.sold.per)! };
  };
  const pay = share(gopTerm("wages"));
  // a share of sales that are not whole is without them, and every account can have its line
  const wages = pay.why?.key === "not_matched" && total.value === null ? total : pay;
  /** What each figure is without, of the costs that nobody entered or of the stock that is not known. */
  const without = (what: "unentered" | "unknown"): Figures["unentered"] => {
    const of = (...cells: (Cell | undefined)[]) => {
      const list = new Set(cells.flatMap((c) => c?.[what] ?? []));
      return LINE_KEYS.filter((k) => list.has(k));
    };
    const [gop, ebitda, net] = (["gop", "ebitda", "netProfit"] as const).map((k) => of(get(k)));
    const stock = of(food.of("stock"));
    return {
      goppar: gop,
      gop,
      gopMargin: gop,
      ebitda,
      ebitdaMargin: ebitda,
      breakEven: ebitda,
      netProfit: net,
      netMargin: net,
      costPerRoom: of(rooms.of("wages"), rooms.of("direct")),
      fbGrossProfit: stock,
      fbGrossMargin: stock,
      primeCost: of(food.of("stock"), food.of("wages")),
      wages: of(gopTerm("wages")),
    };
  };

  const values = {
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
  return {
    values,
    stock: food.of("stock")?.stock,
    unentered: without("unentered"),
    unknown: without("unknown"),
  };
}

/** What is left of the sales of food and drink after its own stock, in hundredths of a per cent. */
export function foodMargin(
  view: PlView,
  plan: PlView | null,
): {
  now: Value;
  plan: Value | null;
  unentered: LineKey[];
  unknown: LineKey[];
  stock?: StockLabel;
} {
  const none = out("not_set");
  const of = (v: PlView) =>
    figures(v, { sold: none, available: none, covers: none, minutes: none }, view);
  const now = of(view);
  return {
    now: now.values.fbGrossMargin,
    plan:
      plan &&
      (alike(view, plan, "fbGrossMargin") ? of(plan).values.fbGrossMargin : out("not_alike")),
    unentered: now.unentered.fbGrossMargin ?? [],
    unknown: now.unknown.fbGrossMargin ?? [],
    ...(now.values.fbGrossMargin.value !== null && now.stock ? { stock: now.stock } : {}),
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
    available: rooms((c) => c.rooms_available ?? 0),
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
    figures(
      o.plan,
      {
        sold:
          nights === null || soldBp === null
            ? out("not_set")
            : { value: nights * soldBp, per: 10_000 },
        available: nights === null ? out("not_set") : { value: nights, per: 1 },
        covers: covers === null ? out("not_set") : { value: covers, per: 1 },
        minutes: out("not_set"),
      },
      o.view,
    ).values;
  /** They have sales or costs of their own, and nothing to sell a night in. */
  const noRooms =
    o.place === null && withRooms.length
      ? o.counts
          .map((c) => c.location_id)
          .filter(
            (id) =>
              !withRooms.some((c) => c.location_id === id) &&
              o.rows.some((r) => r.locationId === id && r.amountPence),
          )
      : [];
  return (Object.keys(KEY_FIGURES) as KeyGroup[])
    .filter((g) => (g === "rooms" ? withRooms.length : g === "food_drink" ? withFood.length : true))
    .map((group) => ({
      group,
      rows: (Object.entries(KEY_FIGURES[group]) as [KeyKey, Unit][])
        // The company's tax belongs to no property.
        .filter(([key]) => o.place === null || (key !== "netProfit" && key !== "netMargin"))
        .map(([key, unit]) => {
          const value = now.values[key];
          return {
            key,
            unit,
            now:
              o.open && MONEY_BY_COUNT.has(key) && value.why?.key !== "hidden"
                ? out("not_over")
                : value,
            plan: plan && (alike(o.view, o.plan!, key) ? plan[key] : out("not_alike")),
            unentered: value.why?.key === "hidden" ? [] : (now.unentered[key] ?? []),
            unknown: value.why?.key === "hidden" ? [] : (now.unknown[key] ?? []),
            noRooms: key === "trevpar" || key === "goppar" ? noRooms : [],
            ...(HOLD_STOCK.has(key) && now.stock ? { stock: now.stock } : {}),
          };
        }),
    }));
}
