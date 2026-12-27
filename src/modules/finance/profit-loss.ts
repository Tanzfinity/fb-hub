import { addMonths } from "./months";
import { isPayLine, type FinanceSetup } from "./setup";
import {
  buildStatement,
  isUnknown,
  LINE_KEYS,
  lineSection,
  marginBp,
  stockLabel,
  type Area,
  type Figure,
  type FinRow,
  type LineKey,
  type Section,
  type Statement,
  type StockLabel,
} from "./statement";

/**
 * The profit and loss as rows with an amount, a share of sales and a state in words: the screen and the downloads are
 * both made from it, so a file never holds more than the page. The figures are those of statement.ts. Pure.
 */

/** What stands where an amount would, or beside it ("estimate"); messages: finance.pl.words. */
export const WORDS = [
  "ok",
  "estimate",
  "missing",
  "not_connected",
  "choose_source",
  "held_by_business",
  "not_entered",
  "not_known",
  "not_matched",
  "incomplete",
  "hidden",
] as const;
export type Word = (typeof WORDS)[number];

export type Cell = {
  pence: number | null;
  word: Word;
  /** Share of sales, see marginBp(). */
  marginBp: number | null;
  margin: "known" | "no_sales" | "unknown" | "hidden";
  /** Why it is hidden; messages: finance.hidden. */
  reasons: string[];
  /** The lines without an amount that a figure needs. */
  missing: LineKey[];
  /** The months in which a line has no amount. */
  months: string[];
  /** The budgeted costs in it that nobody entered: it keeps its amount, and is not compared with anything. */
  unentered: LineKey[];
  /** The months of those. */
  unenteredIn: string[];
  /** The lines of stock in it that are not known: it is without them, an estimate, and not compared with anything. */
  unknown: LineKey[];
  /** What is known of the stock in it: used, as counted, or only bought. Left out without any. */
  stock?: StockLabel;
};

/** An amount that is without something: nothing says better or worse of it. */
export const isPartial = (c: Pick<Cell, "unentered" | "unknown">) =>
  c.unentered.length > 0 || c.unknown.length > 0;

/** The rows that are not a line of the set-up; messages: finance.pl.rows. */
export const PL_ROWS = [
  "sales",
  "pay",
  "grossProfit",
  "gop",
  "ebitda",
  "adjustedEbitda",
  "profitBeforeTax",
  "netProfit",
  "partProfit",
  "stock",
  "wages",
  "direct",
  "shared",
  "property",
  "oneOff",
  "writtenOff",
  "assetSales",
  "interest",
  "tax",
  "unmatched",
] as const;
export type PlRowKey = (typeof PL_ROWS)[number];

export type Term = { key: PlRowKey; sign: 1 | -1; cell: Cell };
export type PlRow = {
  /** A line, one of PL_ROWS, or a part of the business in `parts`. */
  key: string;
  kind: "line" | "total" | "profit";
  cell: Cell;
  /** How a profit is worked out. */
  terms?: Term[];
};
export const PL_SECTIONS = [
  "sales",
  "stock",
  "wages",
  "direct",
  "shared",
  "property",
  "below",
] as const;
export type PlSection = (typeof PL_SECTIONS)[number];

export type PlView = {
  sections: { key: PlSection; rows: PlRow[] }[];
  /** The profit of each part of the business, before shared costs. */
  parts: PlRow[];
  statement: Statement;
  /** Whether any amount is an estimate. */
  estimate: boolean;
  /** Nothing was worked out, so nothing is known: not the same as nothing spent. */
  empty: boolean;
  /** A month in it is not over: a budget for the whole of it says nothing about better or worse yet. */
  open: boolean;
  /** How many months it adds up. */
  months: number;
  /** The part that is looked at alone. */
  part: Part | null;
  /** The parts of the business that have something of a stock, wage or department cost. Hidden pay is not in it. */
  places: Places;
  /** The same for each property, for a view of the whole business. */
  placesOf: ReadonlyMap<string, Places>;
  /** What each property (null: the business itself) has rows of, for a figure that needs a cost by part of the business. */
  kept: Kept[];
};
export type Kept = Pick<FinRow, "locationId" | "area" | "line" | "status"> & { zero: boolean };
/** What public.fin_unentered() returns: budgeted costs without anything entered. `anywhere`: nobody can say at which property. */
export type Unentered = {
  location_id: string | null;
  anywhere: boolean;
  month: string;
  line: LineKey;
  area: Area;
};
type Places = ReadonlyMap<LineKey, ReadonlySet<Area>>;

/** As rows of the statement, so that each stands in every figure that would hold its amount. */
export const unenteredRows = (list: Unentered[]): FinRow[] =>
  list.map((u) => ({
    locationId: u.location_id,
    month: u.month,
    area: u.area,
    line: u.line,
    amountPence: null,
    status: "not_entered",
    source: u.anywhere ? ANYWHERE : "budgeted",
  }));
export const ANYWHERE = "budgeted_anywhere";
const notEntered = (r: Pick<FinRow, "status">) => r.status === "not_entered";

const GAPS = ["choose_source", "not_connected", "missing"] as const;
/** The parts that can be looked at alone. What is shared belongs to none of them. */
export const PARTS = ["rooms", "food_drink", "events", "spa", "other"] as const satisfies Area[];
export type Part = (typeof PARTS)[number];

const placesIn = (rows: Pick<FinRow, "line" | "area">[]): Places => {
  const places = new Map<LineKey, Set<Area>>();
  for (const r of rows)
    if (r.area !== "all") places.set(r.line, (places.get(r.line) ?? new Set()).add(r.area));
  return places;
};
const placesByProperty = (rows: Pick<FinRow, "line" | "area" | "locationId">[]) =>
  new Map(
    [...new Set(rows.flatMap((r) => r.locationId ?? []))].map((id) => [
      id,
      placesIn(rows.filter((r) => r.locationId === id)),
    ]),
  );
/** A budget of the whole business has no properties in it: where the budget of each has its costs, from public.fin_budget_rows(). */
export const withPlaced = (
  view: PlView,
  placed: { location_id: string; line: LineKey; area: Area }[],
): PlView => ({
  ...view,
  placesOf: placesByProperty(placed.map((p) => ({ ...p, locationId: p.location_id }))),
});

export function buildView(
  rows: FinRow[],
  o: {
    /** null: the whole business. */
    place: string | null;
    /** Without pay access all pay is one line: which rows are hidden can differ by month and property. */
    seesPay: boolean;
    inUse: (month: string) => string[];
    part?: Part | null;
    open?: boolean;
  },
): PlView {
  const real = rows.filter((r) => !notEntered(r));
  const st = buildStatement(real, o.inUse);
  const months = [...new Set(rows.map((r) => r.month))].sort();
  const loose = rows.some((r) => r.line === "accounts_not_matched");
  const at = (r: FinRow) => `${r.month} ${r.locationId}`;
  const totals = new Set(rows.filter((r) => r.area === "all").map(at));
  /** Hidden pay that one amount covers adds nothing to the whole, and says nothing about it. */
  const counted = (r: FinRow) => r.status !== "hidden" || r.area === "all" || !totals.has(at(r));

  const share = (
    pence: number | null,
    word: Word,
    of: Figure,
  ): Pick<Cell, "marginBp" | "margin"> => {
    if (word === "hidden") return { marginBp: null, margin: "hidden" };
    if (pence === null || loose || of.pence === null) return { marginBp: null, margin: "unknown" };
    const bp = marginBp(pence, of.pence);
    return { marginBp: bp, margin: bp === null ? "no_sales" : "known" };
  };
  const cell = (list: FinRow[], of = st.sales, whole = true): Cell => {
    const none = list.filter(notEntered);
    const own = (whole ? list.filter(counted) : list).filter((r) => !notEntered(r));
    const known = own.filter((r) => r.amountPence !== null);
    const unknown = own.filter(isUnknown);
    const gap = GAPS.find((g) => own.some((r) => r.status === g));
    const gaps = own.filter((r) => GAPS.some((g) => g === r.status));
    const hidden = own.filter((r) => r.status === "hidden");
    const word: Word = hidden.length
      ? "hidden"
      : (gap ??
        (own.length === 0 && none.length > 0
          ? "not_entered"
          : own.length > 0 && known.length === 0
            ? unknown.length
              ? "not_known"
              : "held_by_business"
            : unknown.length || own.some((r) => r.status === "estimate")
              ? "estimate"
              : "ok"));
    const pence =
      word === "ok" || word === "estimate" ? known.reduce((n, r) => n + r.amountPence!, 0) : null;
    return {
      pence,
      word,
      ...share(pence, word, of),
      ...labelled(own, pence),
      reasons: [...new Set(hidden.map((r) => r.source))],
      missing: LINE_KEYS.filter((k) => gaps.some((r) => r.line === k)),
      months: [...new Set(gaps.map((r) => r.month))].sort(),
      unentered: word === "hidden" ? [] : LINE_KEYS.filter((k) => none.some((r) => r.line === k)),
      unenteredIn: word === "hidden" ? [] : [...new Set(none.map((r) => r.month))].sort(),
      unknown: word === "hidden" ? [] : LINE_KEYS.filter((k) => unknown.some((r) => r.line === k)),
    };
  };
  /** The label belongs to stock and to what is left after it; pay is no less an estimate for it. */
  const labelled = (list: FinRow[], pence: number | null): Pick<Cell, "stock"> => {
    const stock =
      pence === null ? null : stockLabel(list.filter((r) => lineSection(r.line) === "stock"));
    return stock ? { stock } : {};
  };
  /** A figure of the statement, with the reasons and gaps of the rows it is made of. */
  const figure = (f: Figure, made: (r: FinRow) => boolean, of = st.sales, whole = true): Cell => {
    const list = rows.filter(made);
    const from = cell(list, of, whole);
    const word: Word = f.state;
    const lines = new Set(LINE_KEYS.filter((k) => st.missing.includes(k) && needs(k, made)));
    return {
      pence: f.pence,
      word,
      ...share(f.pence, word, of),
      ...labelled(list, f.pence),
      reasons:
        word !== "hidden" ? [] : from.reasons.length ? from.reasons : ["accounts_not_matched"],
      missing: [...lines],
      months: [],
      unentered: word === "hidden" ? [] : from.unentered,
      unenteredIn: word === "hidden" ? [] : from.unenteredIn,
      unknown: word === "hidden" ? [] : from.unknown,
    };
  };
  const needs = (k: LineKey, made: (r: FinRow) => boolean) =>
    k === "accounts_not_matched" ||
    made({ line: k, area: "shared", locationId: null } as FinRow) ||
    rows.some((r) => r.line === k && made(r));
  const term = (key: PlRowKey, sign: 1 | -1, c: Cell): Term => ({ key, sign, cell: c });
  const line = (key: LineKey, made: (r: FinRow) => boolean, of?: Figure, whole = true): PlRow[] => {
    const list = rows.filter((r) => r.line === key && made(r));
    if (key === "accounts_not_matched" && list.length) {
      const c = cell(list);
      return [
        {
          key,
          kind: "line",
          cell: c.pence === null ? c : { ...c, word: "not_matched" },
        },
      ];
    }
    const c = cell(list, of, whole);
    // Nobody can assume that there is no depreciation, interest or tax: a month without a row is a gap.
    if (
      lineSection(key) === "below" &&
      st.missing.includes(key) &&
      (c.pence !== null || c.word === "not_entered")
    ) {
      const answered = new Set(list.filter((r) => !notEntered(r)).map((r) => r.month));
      return [
        {
          key,
          kind: "line",
          cell: {
            ...c,
            pence: null,
            word: "missing",
            marginBp: null,
            margin: "unknown",
            missing: [key],
            months: months.filter((m) => !answered.has(m)),
            unentered: [],
            unenteredIn: [],
            unknown: [],
          },
        },
      ];
    }
    return list.length ? [{ key, kind: "line", cell: c }] : [];
  };
  const lines = (
    section: Section,
    made: (r: FinRow) => boolean = () => true,
    of?: Figure,
    whole = true,
  ) => {
    const keys = LINE_KEYS.filter((k) => lineSection(k) === section);
    if (section !== "wages" || o.seesPay) return keys.flatMap((k) => line(k, made, of, whole));
    const list = rows.filter((r) => isPayLine(r.line) && made(r));
    // An agency's own bill is a bill; everything else is pay.
    const bill = (r: FinRow) =>
      r.line === "agency" && r.status !== "hidden" && !r.source.endsWith("_combined");
    const pay = list.filter((r) => !bill(r));
    const bills = list.filter(bill);
    return [
      ...(pay.length ? [{ key: "pay", kind: "line" as const, cell: cell(pay, of, whole) }] : []),
      ...(bills.length
        ? [{ key: "agency", kind: "line" as const, cell: cell(bills, of, whole) }]
        : []),
    ];
  };
  const of = (...sections: Section[]) => {
    const set = new Set(sections);
    return (r: FinRow) => set.has(lineSection(r.line));
  };
  const sum = (...sections: Section[]) => cell(rows.filter(of(...sections)));

  const partRow = (part: Part, key: string): PlRow => {
    const a = st.areas[part];
    const own = (s: Section) => rows.filter((r) => r.area === part && lineSection(r.line) === s);
    const one = (s: Section) => cell(own(s), a.sales, false);
    return {
      key,
      kind: "profit",
      cell: figure(
        a.profit,
        (r) => r.area === part && of("sales", "stock", "wages", "direct")(r),
        a.sales,
        false,
      ),
      terms: [
        term("sales", 1, one("sales")),
        term("stock", -1, one("stock")),
        term("wages", -1, one("wages")),
        term("direct", -1, one("direct")),
      ],
    };
  };
  const estimate = rows.some((r) => r.status === "estimate");
  const placed = real.filter(
    (r) =>
      ["stock", "wages", "direct"].includes(lineSection(r.line)) &&
      r.area !== "all" &&
      r.status !== "hidden" &&
      r.status !== "held_by_business" &&
      r.amountPence !== 0,
  );
  const places = placesIn(placed);
  const placesOf = placesByProperty(placed);
  const about = {
    estimate,
    empty: real.length === 0,
    open: o.open ?? false,
    months: months.length,
    places,
    placesOf,
    kept: real
      .filter((r) => ["sales", "stock", "wages", "direct"].includes(lineSection(r.line)))
      .map(({ locationId, area, line, status, amountPence }) => ({
        locationId,
        area,
        line,
        status,
        zero: amountPence === 0,
      })),
  };
  if (o.part) {
    const part = o.part;
    const here = (r: FinRow) => r.area === part;
    const { sales } = st.areas[part];
    const profit = partRow(part, "partProfit");
    return {
      sections: (["sales", "stock", "wages", "direct"] as const).map((key) => ({
        key,
        rows: [
          ...lines(key, here, sales, false),
          ...(key === "sales"
            ? [
                {
                  key: "sales",
                  kind: "total" as const,
                  cell: figure(sales, (r) => here(r) && of("sales")(r), sales, false),
                },
              ]
            : key === "direct"
              ? [profit]
              : []),
        ],
      })),
      parts: [],
      statement: st,
      ...about,
      part,
    };
  }

  const GOP: Section[] = ["sales", "stock", "wages", "direct", "shared"];
  const EBITDA: Section[] = [...GOP, "property"];
  const profit = (key: PlRowKey, cell: Cell, terms: Term[]): PlRow => ({
    key,
    kind: "profit",
    cell,
    terms,
  });
  const sales = figure(st.sales, of("sales"));
  const gross = figure(st.grossProfit, of("sales", "stock"));
  const gop = figure(st.gop, of(...GOP));
  const ebitda = figure(st.ebitda, of(...EBITDA));
  const oneOff = cell(rows.filter((r) => r.line === "memo_one_off"));
  const below = lines("below").filter((r) => r.key !== "tax");
  const beforeTax = figure(
    st.profitBeforeTax,
    (r) => of(...EBITDA)(r) || (lineSection(r.line) === "below" && r.line !== "tax"),
  );
  const [taxRow] = line("tax", () => true);
  const [unmatchedRow] = line("accounts_not_matched", () => true);
  const whole = o.place === null;
  const net = figure(st.netProfit, (r) => of(...EBITDA, "below", "unmatched")(r));
  // The accounts not matched count here, so they are no gap of the net profit.
  const netCell = {
    ...net,
    missing: net.missing.filter((k) => k !== "accounts_not_matched"),
  };
  const withBelow = whole || rows.some((r) => lineSection(r.line) === "below");
  const sections: PlView["sections"] = [
    { key: "sales", rows: [...lines("sales"), { key: "sales", kind: "total", cell: sales }] },
    {
      key: "stock",
      rows: [
        ...lines("stock"),
        profit("grossProfit", gross, [term("sales", 1, sales), term("stock", -1, sum("stock"))]),
      ],
    },
    { key: "wages", rows: lines("wages") },
    { key: "direct", rows: lines("direct") },
    {
      key: "shared",
      rows: [
        ...lines("shared"),
        profit("gop", gop, [
          term("grossProfit", 1, gross),
          term("wages", -1, sum("wages")),
          term("direct", -1, sum("direct")),
          term("shared", -1, sum("shared")),
        ]),
      ],
    },
    {
      key: "property",
      rows: [
        ...lines("property"),
        profit("ebitda", ebitda, [term("gop", 1, gop), term("property", -1, sum("property"))]),
        ...(oneOff.pence
          ? [
              profit("adjustedEbitda", figure(st.adjustedEbitda, of(...EBITDA)), [
                term("ebitda", 1, ebitda),
                term("oneOff", 1, oneOff),
              ]),
            ]
          : []),
      ],
    },
    {
      key: "below",
      rows: [
        ...(withBelow
          ? [
              ...below,
              profit("profitBeforeTax", beforeTax, [
                term("ebitda", 1, ebitda),
                term(
                  "writtenOff",
                  -1,
                  figure(st.depreciationAmortisation, isOneOf("depreciation", "amortisation")),
                ),
                ...(rows.some((r) => r.line === "asset_sales")
                  ? [term("assetSales", 1, figure(st.assetSales, isOneOf("asset_sales")))]
                  : []),
                term(
                  "interest",
                  -1,
                  figure(st.interest, isOneOf("interest_paid", "interest_received")),
                ),
              ]),
            ]
          : []),
        ...(whole && taxRow ? [taxRow] : []),
        ...(unmatchedRow ? [unmatchedRow] : []),
        ...(whole
          ? [
              profit("netProfit", netCell, [
                term("profitBeforeTax", 1, beforeTax),
                term("tax", -1, taxRow?.cell ?? cell([])),
                ...(unmatchedRow ? [term("unmatched", -1, unmatchedRow.cell)] : []),
              ]),
            ]
          : []),
      ],
    },
  ];
  return {
    sections: sections.filter((s) => s.rows.length > 0),
    parts: PARTS.filter((a) => rows.some((r) => r.area === a)).map((a) => partRow(a, a)),
    statement: st,
    ...about,
    part: null,
  };
}

/** The lines without an amount that a figure of this view needs: a property is not asked for the company's tax. */
export function gapsOf(v: PlView): LineKey[] {
  const open = new Set(allRows(v).flatMap((r) => r.cell.missing));
  return LINE_KEYS.filter((k) => open.has(k));
}

/** The budgeted costs that nobody entered. */
export function unenteredOf(v: PlView): LineKey[] {
  const open = new Set(allRows(v).flatMap((r) => r.cell.unentered));
  return LINE_KEYS.filter((k) => open.has(k));
}

/** The lines of stock that nothing is known of. */
export function unknownOf(v: PlView): LineKey[] {
  const open = new Set(allRows(v).flatMap((r) => r.cell.unknown));
  return LINE_KEYS.filter((k) => open.has(k));
}

const isOneOf =
  (...keys: LineKey[]) =>
  (r: FinRow) =>
    keys.includes(r.line);

const allRows = (v: PlView) => [...v.sections.flatMap((s) => s.rows), ...v.parts];
export const findRow = (v: PlView, key: string): PlRow | undefined =>
  allRows(v).find((r) => r.key === key);

const linesIn = (section: Section) => LINE_KEYS.filter((k) => lineSection(k) === section);
/** Every row in its place: a line always stands above the figures that it is in. */
const ORDER: string[] = [
  ...linesIn("sales"),
  "sales",
  ...linesIn("stock"),
  "grossProfit",
  "pay",
  ...linesIn("wages"),
  ...linesIn("direct"),
  "partProfit",
  ...linesIn("shared"),
  "gop",
  ...linesIn("property"),
  "ebitda",
  "adjustedEbitda",
  ...linesIn("below").filter((k) => k !== "tax"),
  "profitBeforeTax",
  "tax",
  "accounts_not_matched",
  "netProfit",
  ...PARTS,
];
const placeOf = (row: PlRow) => ORDER.indexOf(row.key);

export type ShownRow = {
  row: PlRow;
  /** False: only the budget or the year before has it. */
  own: boolean;
};
export type ShownSection = { key: PlSection | "parts"; rows: ShownRow[] };
const rowsIn = (v: PlView, section: PlSection | "parts") =>
  section === "parts" ? v.parts : (v.sections.find((s) => s.key === section)?.rows ?? []);

/**
 * The rows of a statement with what only the views beside it have, each in its place. The page and the files are both made from
 * this, so an amount that is in a total is never left out, also where the statement itself has nothing of the kind.
 */
export function shownSections(v: PlView, others: (PlView | null | undefined)[]): ShownSection[] {
  return PL_SECTIONS.map((key) => ({ key, rows: shownRows(v, others, key) })).filter(
    (s) => s.rows.length > 0,
  );
}
export function shownRows(
  v: PlView,
  others: (PlView | null | undefined)[],
  section: PlSection | "parts",
): ShownRow[] {
  const rows = rowsIn(v, section).map((row) => ({ row, own: true }));
  for (const other of others)
    for (const row of other ? rowsIn(other, section) : [])
      if (!rows.some((r) => r.row.key === row.key)) rows.push({ row, own: false });
  return rows.sort((a, b) => placeOf(a.row) - placeOf(b.row));
}

/**
 * What a view that arrives later adds to rows that are on the page already: the rows that belong above `figure` and below the
 * figure before it. null: those below the last figure.
 */
export function lateRows(
  shown: ShownRow[],
  later: PlView,
  section: PlSection | "parts",
  figure: string | null,
): PlRow[] {
  const figures = shown.filter((r) => r.row.kind !== "line").map((r) => r.row);
  const i = figure === null ? figures.length : figures.findIndex((r) => r.key === figure);
  const from = i > 0 ? placeOf(figures[i - 1]) : -1;
  const to = figure === null ? ORDER.length : placeOf(figures[i]);
  return rowsIn(later, section)
    .filter((r) => !shown.some((s) => s.row.key === r.key))
    .filter((r) => placeOf(r) > from && placeOf(r) < to)
    .sort((a, b) => placeOf(a) - placeOf(b));
}

/**
 * The costs that stand in another part of the business in one of the two, so that a part, or a cost of it, can't be compared. Like
 * for like is: both have the cost in this part and neither or both share some of it, or the other has it nowhere, or only in parts where this one has it too.
 */
export function misplaced(v: PlView, plan: PlView, row: Pick<PlRow, "key" | "kind">): LineKey[] {
  const part = PARTS.find((p) => p === row.key) ?? v.part;
  if (!part || row.kind === "total") return [];
  const asked =
    row.kind === "profit"
      ? LINE_KEYS
      : row.key === "pay"
        ? (["wages", "employer_costs"] as const)
        : [row.key as LineKey];
  const differs = (now: Places | undefined, budget: Places | undefined, line: LineKey) => {
    const a = now?.get(line);
    const b = budget?.get(line);
    if (!a || !b) return false;
    if (a.has(part) && b.has(part)) return a.has("shared") !== b.has("shared");
    if (!a.has(part) && !b.has(part)) return false;
    const [has, not] = a.has(part) ? [a, b] : [b, a];
    // What one of them has shared can be this part's, also when the other shares some too.
    return [...not].some((x) => x === "shared" || !has.has(x));
  };
  // Added up, two properties can hide that one of them has the cost elsewhere.
  return asked.filter(
    (line) =>
      differs(v.places, plan.places, line) ||
      [...plan.placesOf].some(([id, budget]) => differs(v.placesOf.get(id), budget, line)),
  );
}

// The address ------------------------------------------------------------------------------

export type Span = "month" | "year";
export const spanFrom = (value: unknown): Span => (value === "year" ? "year" : "month");
export const partFrom = (value: unknown): Part | null => PARTS.find((p) => p === value) ?? null;

/**
 * The months of a month, or of the business year up to it, with the same months a year before. The year so far has only months
 * that are over, unless it has just begun. `now`: this month.
 */
export function periodOf(month: string, span: Span, yearStart: number, now: string) {
  const back = (Number(month.slice(5, 7)) - yearStart + 12) % 12;
  const from = span === "year" ? addMonths(month, -back) : month;
  const to = span === "year" && month >= now && from < month ? addMonths(now, -1) : month;
  return { from, to, before: { from: addMonths(from, -12), to: addMonths(to, -12) } };
}

/** null: the whole business. undefined: this person has no property here. */
export function placeFrom(
  setup: FinanceSetup,
  asked: unknown,
  current: string | null | undefined,
): string | null | undefined {
  const known = [...setup.locations, ...setup.closed_locations].find((l) => l.id === asked);
  if (known) return known.id;
  if (setup.whole_business) return null;
  return (setup.locations.find((l) => l.id === current) ?? setup.locations[0])?.id;
}
