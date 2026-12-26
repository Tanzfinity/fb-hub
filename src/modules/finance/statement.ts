/**
 * Turns the monthly rows of public.fin_profit_and_loss() into a profit and loss.
 * Pure: no database and no rounding of amounts (every row is already whole pence without VAT).
 *
 * A figure that is missing, not connected, waiting for a choice or hidden never counts as £0: whatever
 * it belongs to has no amount and says why. EBITDA here is after rent.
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
  interest_paid: "below",
  interest_received: "below",
  tax: "below",
  memo_waste: "memo",
  memo_one_off: "memo",
} as const;
export type LineKey = keyof typeof LINE_SECTIONS;
export const LINE_KEYS = Object.keys(LINE_SECTIONS) as LineKey[];

export type RowStatus =
  "ok" | "estimate" | "missing" | "not_connected" | "choose_source" | "hidden";

export type FinRow = {
  /** null: a cost of the business itself, or (area "all") of every property together. */
  locationId: string | null;
  month: string;
  /** "all": the wages of the groups hidden to protect one person's pay, as one amount. */
  area: Area | "all";
  line: LineKey;
  amountPence: number | null;
  status: RowStatus;
};

export type FigureState = "ok" | "estimate" | "incomplete" | "hidden";
export type Figure = {
  /** null when the state is "incomplete" or "hidden". */
  pence: number | null;
  /** Hundredths of a per cent of sales; null ("n/a") without sales. */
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
  stockUsed: Figure;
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
  /** Paid less received. */
  interest: Figure;
  profitBeforeTax: Figure;
  tax: Figure;
  netProfit: Figure;
  ebitdaFromBottom: Figure;
  /** True only when EBITDA is known from both directions and the two are equal. */
  agrees: boolean;
  missing: LineKey[];
};

/** Hundredths of a per cent, half away from zero. null without an amount or without sales. */
export function marginBp(pence: number | null, salesPence: number | null): number | null {
  if (pence === null || salesPence === null || salesPence <= 0) return null;
  const bp = Math.round((Math.abs(pence) * 10_000) / salesPence);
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
  if (row.amountPence === null) return "incomplete";
  return row.status === "ok" || row.status === "estimate" ? row.status : "incomplete";
}

export function buildStatement(rows: FinRow[]): Statement {
  // No rows means nothing was worked out, which is not the same as a month of £0.
  const nothing: Sum = { pence: 0, state: rows.length === 0 ? "incomplete" : "ok" };
  const sum = (pick: (row: FinRow) => boolean, state = rowState): Sum =>
    rows
      .filter(pick)
      .reduce<Sum>((t, r) => plus(t, { pence: r.amountPence ?? 0, state: state(r) }), nothing);
  const section = (r: FinRow) => LINE_SECTIONS[r.line];

  // Hidden wages are inside a total when one amount covers them (same month; same property or the
  // whole business). That amount then decides the state, and the hidden rows add nothing.
  const totals = rows.filter((r) => r.area === "all");
  const inTotal = (r: FinRow) =>
    totals.some(
      (t) => t.month === r.month && (t.locationId === null || t.locationId === r.locationId),
    );
  const totalState = (r: FinRow) =>
    r.status === "hidden" && r.area !== "all" && inTotal(r) ? "ok" : rowState(r);

  const sales = sum((r) => section(r) === "sales");
  const salesPence = isKnown(sales) ? sales.pence : null;
  const figure = (s: Sum, of: number | null = salesPence): Figure => {
    const pence = isKnown(s) ? s.pence : null;
    return { pence, marginBp: marginBp(pence, of), state: s.state };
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
  const ebitdaBeforeRent = minus(
    gop,
    sum((r) => section(r) === "property" && r.line !== "rent"),
  );
  const ebitda = minus(ebitdaBeforeRent, line("rent"));
  const writtenOff = plus(line("depreciation"), line("amortisation"));
  const interest = minus(line("interest_paid"), line("interest_received"));
  const beforeTax = minus(ebitda, writtenOff, interest);
  const tax = line("tax");
  const net = minus(beforeTax, tax);
  const fromBottom = [tax, interest, writtenOff].reduce((t, b) => plus(t, b), net);

  const absent = new Set(rows.filter((r) => rowState(r) === "incomplete").map((r) => r.line));

  return {
    sales: figure(sales),
    stockUsed: figure(stock),
    grossProfit: figure(minus(sales, stock)),
    areas,
    shared: figure(shared),
    gop: figure(gop),
    ebitdaBeforeRent: figure(ebitdaBeforeRent),
    ebitda: figure(ebitda),
    adjustedEbitda: figure(plus(ebitda, line("memo_one_off"))),
    depreciationAmortisation: figure(writtenOff),
    interest: figure(interest),
    profitBeforeTax: figure(beforeTax),
    tax: figure(tax),
    netProfit: figure(net),
    ebitdaFromBottom: figure(fromBottom),
    agrees: isKnown(ebitda) && isKnown(fromBottom) && ebitda.pence === fromBottom.pence,
    missing: LINE_KEYS.filter((key) => absent.has(key)),
  };
}

function isKnown(s: Sum): boolean {
  return s.state === "ok" || s.state === "estimate";
}
