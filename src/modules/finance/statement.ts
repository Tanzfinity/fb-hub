/**
 * Turns the monthly rows of public.fin_profit_and_loss() into a profit and loss.
 * Pure: no database and no rounding of amounts (every row is already whole pence without VAT).
 *
 * A figure that is missing, not connected, waiting for a choice or hidden never counts as £0: whatever
 * it belongs to has no amount and says why. EBITDA here is after rent. Profit before tax needs depreciation
 * and interest, and net profit needs tax: entered, or marked as "none" by the business (a £0 row). Without a
 * row in every month they are incomplete, and named in "missing".
 *
 * Accounts from a file that nobody has matched yet are one row, as a cost ("accounts_not_matched"). They count in the
 * net profit, so it agrees with the accounts. They could belong to any other figure, so every other figure stays open.
 *
 * A cost that the business holds for a property is a row without an amount ("held_by_business"). It is not missing:
 * the property's profit is shown, before that cost. It is named in "heldByBusiness", with a note, unless the
 * business's own row for the same line and month is in the statement too.
 */

export const AREAS = ["rooms", "food_drink", "events", "spa", "other", "shared"] as const;
export type Area = (typeof AREAS)[number];

/** Mirrors private.fin_lines (migration 20270110100020), in its order. */
const LINE_SECTIONS = {
  sales_rooms: "sales",
  sales_food_drink: "sales",
  sales_events: "sales",
  sales_spa: "sales",
  sales_other: "sales",
  stock_food: "stock",
  stock_drink: "stock",
  stock_other: "stock",
  wages: "wages",
  employer_costs: "wages",
  agency: "wages",
  laundry: "direct",
  guest_supplies: "direct",
  commissions: "direct",
  card_fees: "direct",
  music_entertainment: "direct",
  other_direct: "direct",
  admin: "shared",
  it: "shared",
  marketing: "shared",
  repairs: "shared",
  energy: "shared",
  cleaning: "shared",
  professional_fees: "shared",
  training: "shared",
  other_shared: "shared",
  rent: "property",
  business_rates: "property",
  insurance: "property",
  management_fees: "property",
  depreciation: "below",
  amortisation: "below",
  asset_sales: "below",
  interest_paid: "below",
  interest_received: "below",
  tax: "below",
  accounts_not_matched: "unmatched",
  memo_waste: "memo",
  memo_one_off: "memo",
} as const;
export type LineKey = keyof typeof LINE_SECTIONS;
export const LINE_KEYS = Object.keys(LINE_SECTIONS) as LineKey[];
export type Section = (typeof LINE_SECTIONS)[LineKey];
export const lineSection = (line: LineKey): Section => LINE_SECTIONS[line];
/** Depreciation, interest and tax: the business itself can answer these. */
export const isBelowEbitda = (line: LineKey) => LINE_SECTIONS[line] === "below";

/**
 * Whether a line adds to the net profit or takes from it. Kept apart from the sections on purpose: the bottom
 * figure is one sum over this list, so a line the statement above forgets makes the two disagree.
 */
const ADDS: ReadonlySet<string> = new Set<LineKey>([
  "sales_rooms",
  "sales_food_drink",
  "sales_events",
  "sales_spa",
  "sales_other",
  "interest_received",
  // Money received less the value it had left: a loss is below £0.
  "asset_sales",
]);
/** More of it is better: sales, interest received, and what selling something the business owned brought. */
export const addsToProfit = (line: LineKey) => ADDS.has(line);
/**
 * Below EBITDA: a month without a row for one of these has not been answered. Nobody can assume that there is no
 * depreciation, interest or tax: it is entered, or the business says that it has none.
 */
const NEVER_ASSUMED = ["depreciation", "interest_paid", "tax"] as const;

/** Rows that say that an amount is still to come. A hidden amount was entered. */
const NO_ANSWER = new Set(["missing", "not_connected", "choose_source", "held_by_business"]);

/**
 * What nobody has answered in one month. The business answers for everything it has; one property only for itself, so
 * without the business every property in use that month has to answer. `places`: those that have not, when others
 * have.
 */
export function unansweredLines(
  rows: { place: string | null; line: string; status: string }[],
  inUse: string[],
): { line: (typeof NEVER_ASSUMED)[number]; places?: string[] }[] {
  return NEVER_ASSUMED.flatMap((line) => {
    const by = new Set(
      rows.filter((r) => r.line === line && !NO_ANSWER.has(r.status)).map((r) => r.place),
    );
    if (by.has(null)) return [];
    const left = inUse.filter((p) => !by.has(p));
    if (by.size === 0) return [{ line }];
    return left.length ? [{ line, places: left }] : [];
  });
}

const BESIDE: ReadonlySet<string> = new Set<LineKey>(["memo_waste", "memo_one_off"]);

/** Every word but "counted" is an estimate, with its reason; messages: finance.stockIs. */
export const STOCK_LABELS = ["counted", "estimate", "cost", "added", "unknown"] as const;
export type StockLabel = (typeof STOCK_LABELS)[number];
/**
 * Whether stock is what was used, counted at both ends of the month, or an estimate: from what was bought ("estimate"), because
 * something has no cost ("cost") or came without a delivery ("added"), or because a line is not known ("unknown"). null: from
 * accounts, which have their own way, or nothing. It goes by the source, so a month that was closed before stock was counted says it too.
 */
export function stockLabel(
  rows: Pick<FinRow, "amountPence" | "source" | "status">[],
): StockLabel | null {
  const own = rows.filter(
    (r) => r.amountPence !== null && !r.source.startsWith("accounts") && !isNothing(r),
  );
  if (rows.some(isUnknown)) return rows.some((r) => r.amountPence !== null) ? "unknown" : null;
  if (own.length === 0) return null;
  const rest = own.filter((r) => !isCounted(r));
  if (!rest.length) return "counted";
  return rest.every(isAdded)
    ? "added"
    : rest.every((r) => isAdded(r) || lacksCost(r))
      ? "cost"
      : "estimate";
}
/** Nothing says how much of a line of stock was used: no amount, and no question for anybody. The totals are without it, and say so. */
export const isUnknown = (r: Pick<FinRow, "status">) => r.status === "not_known";
/** Counted at both ends, and something came in without a delivery. */
const isAdded = (r: Pick<FinRow, "source">) => r.source.endsWith("_added");
const lacksCost = (r: Pick<FinRow, "source">) => r.source.endsWith("_some_costs_missing");
const isCounted = (r: Pick<FinRow, "source">) => r.source.endsWith("_counted");
const isNothing = (r: Pick<FinRow, "amountPence" | "source">) =>
  r.amountPence === 0 && !isCounted(r);

/** What a reader must know beside the figures; messages: finance.notes. */
export const NOTES = [
  "purchases_not_stock_used",
  "employer_costs_assumed",
  "employment_allowance_left_out",
  "stock_some_costs_missing",
  "events_not_completed",
  "spa_not_completed",
  "before_costs_held_by_business",
] as const;
export type Note = (typeof NOTES)[number];

/** Why pay is hidden (the source of a hidden row); messages: finance.hidden. */
export const HIDDEN_REASONS = [
  "no_wage_totals",
  "not_released",
  "reopened",
  "pay_changed",
  "few_people",
  "hidden_with_others",
  "few_agency",
  "clocked_agency",
  "typed_pay",
  "accounts_pay",
  "people_not_typed",
  "people_not_entered",
  "accounts_agency",
  "property_pay_recorded",
  "business_pay_shown",
  "accounts_not_matched",
  "budget_wages",
] as const;

export type RowStatus =
  | "ok"
  | "estimate"
  | "missing"
  | "not_connected"
  | "choose_source"
  | "held_by_business"
  | "hidden"
  | "not_known"
  /** The budget has this cost and nobody entered anything (profit-loss.ts, unenteredRows): never a row of the database. */
  | "not_entered";

export type FinRow = {
  /** null: a cost of the business itself. */
  locationId: string | null;
  month: string;
  /** "all": the pay of the groups hidden at this property in this month, as one amount. */
  area: Area | "all";
  line: LineKey;
  amountPence: number | null;
  status: RowStatus;
  /** Where the amount comes from, or why there is none. */
  source: string;
};

export type FigureState = "ok" | "estimate" | "incomplete" | "hidden";
export type Figure = {
  /** null when the state is "incomplete" or "hidden". */
  pence: number | null;
  /** Share of sales, see marginBp(); null ("n/a") without sales. */
  marginBp: number | null;
  state: FigureState;
};

export type AreaStatement = {
  sales: Figure;
  stock: Figure;
  wages: Figure;
  direct: Figure;
  profit: Figure;
};

export type Statement = {
  sales: Figure;
  /** What was used, where stock was counted at both ends of the month; otherwise what was bought. See stockLabel(). */
  purchases: Figure;
  grossProfit: Figure;
  /** "shared" holds what belongs to no single part; its profit is minus the shared costs. */
  areas: Record<Area, AreaStatement>;
  shared: Figure;
  gop: Figure;
  ebitdaBeforeRent: Figure;
  /** After rent. */
  ebitda: Figure;
  adjustedEbitda: Figure;
  depreciationAmortisation: Figure;
  assetSales: Figure;
  /** Paid less received. */
  interest: Figure;
  profitBeforeTax: Figure;
  tax: Figure;
  netProfit: Figure;
  ebitdaFromBottom: Figure;
  /** EBITDA from the top equals EBITDA from the bottom; null when either is not known. */
  agrees: boolean | null;
  missing: LineKey[];
  /** Costs left out of the profit because the business holds them, wholly or in part. */
  heldByBusiness: LineKey[];
  notes: Note[];
};

/**
 * A share of sales in hundredths of a per cent, already rounded to the tenth of a per cent that is shown, half away from
 * zero: 876.45 tenths are 8,760 and never 87.65% first and then 87.7%. This is the only rounding; pl-words.ts prints it.
 * null without an amount or without sales.
 */
export function marginBp(pence: number | null, salesPence: number | null): number | null {
  if (pence === null || salesPence === null || salesPence <= 0) return null;
  const bp = Math.round((Math.abs(pence) * 1_000) / salesPence) * 10;
  return pence < 0 && bp !== 0 ? -bp : bp;
}

type Sum = { pence: number; state: FigureState };
const WORST: FigureState[] = ["ok", "estimate", "incomplete", "hidden"];
const worse = (a: FigureState, b: FigureState) => (WORST.indexOf(a) >= WORST.indexOf(b) ? a : b);
const plus = (a: Sum, b: Sum, sign: 1 | -1 = 1): Sum => ({
  pence: a.pence + sign * b.pence,
  state: worse(a.state, b.state),
});
const minus = (a: Sum, ...rest: Sum[]) => rest.reduce((t, b) => plus(t, b, -1), a);

function rowState(row: FinRow): FigureState {
  if (row.status === "hidden") return "hidden";
  if (row.status === "held_by_business") return "ok";
  if (isUnknown(row)) return "estimate";
  if (row.amountPence === null) return "incomplete";
  return row.status === "ok" || row.status === "estimate" ? row.status : "incomplete";
}

/**
 * `inUse`: the properties that count in a month (setup.ts, locationsIn), for a statement of the whole business. Without
 * it they are read from the rows, and a property where nothing at all is used has none.
 */
export function buildStatement(rows: FinRow[], inUse?: (month: string) => string[]): Statement {
  // No rows means nothing was worked out, which is not the same as a month of £0.
  const nothing: Sum = { pence: 0, state: rows.length === 0 ? "incomplete" : "ok" };
  const sum = (pick: (row: FinRow) => boolean, state = rowState): Sum =>
    rows
      .filter(pick)
      .reduce<Sum>((t, r) => plus(t, { pence: r.amountPence ?? 0, state: state(r) }), nothing);
  const section = (r: FinRow) => LINE_SECTIONS[r.line];

  // Hidden pay is inside a total when one amount covers it (same month and property). That amount then
  // decides the state, and the hidden rows add nothing.
  const totals = rows.filter((r) => r.area === "all");
  const inTotal = (r: FinRow) =>
    totals.some((t) => t.month === r.month && t.locationId === r.locationId);
  const totalState = (r: FinRow) =>
    r.status === "hidden" && r.area !== "all" && inTotal(r) ? "ok" : rowState(r);

  const sales = sum((r) => section(r) === "sales");
  const salesPence = isKnown(sales) ? sales.pence : null;
  // Accounts not matched yet could be sales, stock or anything else.
  const unmatched = sum((r) => section(r) === "unmatched");
  const loose = rows.some((r) => section(r) === "unmatched");
  const open: FigureState = !loose ? "ok" : unmatched.state === "hidden" ? "hidden" : "incomplete";
  const figure = (sum: Sum, of: number | null = salesPence, whole = false): Figure => {
    const s = whole ? sum : { ...sum, state: worse(sum.state, open) };
    const pence = isKnown(s) ? s.pence : null;
    return { pence, marginBp: loose ? null : marginBp(pence, of), state: s.state };
  };

  const areaSums = (area: Area) => {
    const of = (name: string) => sum((r) => r.area === area && section(r) === name);
    const parts = {
      sales: of("sales"),
      stock: of("stock"),
      wages: of("wages"),
      direct: of("direct"),
    };
    return { ...parts, profit: minus(parts.sales, parts.stock, parts.wages, parts.direct) };
  };
  const sharedLines = sum((r) => section(r) === "shared");
  const areas = Object.fromEntries(
    AREAS.map((area) => {
      const a = areaSums(area);
      const profit = area === "shared" ? minus(a.profit, sharedLines) : a.profit;
      const own = isKnown(a.sales) ? a.sales.pence : null;
      return [
        area,
        {
          sales: figure(a.sales, own),
          stock: figure(a.stock, own),
          wages: figure(a.wages, own),
          direct: figure(a.direct, own),
          profit: figure(profit, own),
        },
      ];
    }),
  ) as Record<Area, AreaStatement>;
  const sharedArea = areaSums("shared");
  const shared = minus(sharedLines, sharedArea.profit);

  const stock = sum((r) => section(r) === "stock");
  const wages = sum((r) => section(r) === "wages", totalState);
  const direct = sum((r) => section(r) === "direct");
  const gop = minus(sales, stock, wages, direct, sharedLines);
  const line = (key: LineKey) => sum((r) => r.line === key);
  // Lines that nobody can assume to be £0: every month must have a row for them.
  const months = [...new Set(rows.map((r) => r.month))];
  const unentered = new Set<LineKey>(
    months.flatMap((m) => {
      const own = rows
        .filter((r) => r.month === m)
        .map((r) => ({ place: r.locationId, line: r.line, status: r.status }));
      const places = inUse?.(m) ?? own.flatMap((r) => (r.place === null ? [] : [r.place]));
      return unansweredLines(own, places).map((u) => u.line);
    }),
  );
  const needed = (key: (typeof NEVER_ASSUMED)[number]): Sum => {
    const s = line(key);
    return unentered.has(key) ? { ...s, state: worse(s.state, "incomplete") } : s;
  };
  const ebitdaBeforeRent = minus(
    gop,
    sum((r) => section(r) === "property" && r.line !== "rent"),
  );
  const ebitda = minus(ebitdaBeforeRent, line("rent"));
  const writtenOff = plus(needed("depreciation"), line("amortisation"));
  const interest = minus(needed("interest_paid"), line("interest_received"));
  const assetSales = line("asset_sales");
  const beforeTax = minus(plus(ebitda, assetSales), writtenOff, interest);
  const tax = needed("tax");
  const net = minus(beforeTax, tax, unmatched);
  // The bottom figure does not use anything above: every row once, by its sign.
  const bottom = minus(
    sum((r) => ADDS.has(r.line)),
    sum((r) => !ADDS.has(r.line) && !BESIDE.has(r.line), totalState),
  );
  const fromBottom = minus(
    [tax, interest, writtenOff].reduce((t, b) => plus(t, b), bottom),
    assetSales,
  );

  const absent = new Set<LineKey>([
    ...rows.filter((r) => rowState(r) === "incomplete").map((r) => r.line),
    ...(open === "incomplete" ? (["accounts_not_matched"] as const) : []),
    ...unentered,
  ]);
  const held = new Set(
    rows
      .filter(
        (r) =>
          r.locationId !== null &&
          (r.status === "held_by_business" || r.source.endsWith("_partly_held_by_business")) &&
          !rows.some((b) => b.locationId === null && b.line === r.line && b.month === r.month),
      )
      .map((r) => r.line),
  );
  const fromClock = rows.some(
    (r) =>
      section(r) === "wages" &&
      r.line !== "agency" &&
      (r.source.startsWith("clock") || r.source === "pay_combined"),
  );
  const noted: Record<Note, boolean> = {
    purchases_not_stock_used: rows.some(
      (r) =>
        section(r) === "stock" &&
        r.amountPence !== null &&
        !r.source.startsWith("accounts") &&
        !isCounted(r) &&
        !isAdded(r),
    ),
    employer_costs_assumed: fromClock,
    employment_allowance_left_out: fromClock,
    stock_some_costs_missing: rows.some(lacksCost),
    events_not_completed: rows.some((r) => r.source === "events_not_completed"),
    spa_not_completed: rows.some((r) => r.source === "spa_not_completed"),
    before_costs_held_by_business: held.size > 0,
  };

  return {
    sales: figure(sales),
    purchases: figure(stock),
    grossProfit: figure(minus(sales, stock)),
    areas,
    shared: figure(shared),
    gop: figure(gop),
    ebitdaBeforeRent: figure(ebitdaBeforeRent),
    ebitda: figure(ebitda),
    adjustedEbitda: figure(plus(ebitda, line("memo_one_off"))),
    depreciationAmortisation: figure(writtenOff),
    assetSales: figure(assetSales),
    interest: figure(interest),
    profitBeforeTax: figure(beforeTax),
    tax: figure(tax),
    netProfit: figure(net, salesPence, true),
    ebitdaFromBottom: figure(fromBottom),
    agrees:
      !loose && isKnown(ebitda) && isKnown(fromBottom) ? ebitda.pence === fromBottom.pence : null,
    missing: LINE_KEYS.filter((key) => absent.has(key)),
    heldByBusiness: LINE_KEYS.filter((key) => held.has(key)),
    notes: NOTES.filter((note) => noted[note]),
  };
}

function isKnown(s: Sum): boolean {
  return s.state === "ok" || s.state === "estimate";
}
