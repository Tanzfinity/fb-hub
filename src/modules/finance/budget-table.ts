import { budgetRows, SALES_DRIVERS, daysIn, type Budget } from "./budget";
import { buildView, findRow, type Cell, type PlView } from "./profit-loss";
import type { FinRow } from "./statement";

/**
 * A budget as picture 6 shows it: sales by type, the costs in groups and EBITDA, by month and for the year. Every cell comes from the
 * view of the profit and loss, so the two hide the same and add up the same way. Pure.
 */
export type BudgetRow = {
  /** A sales line, or one of the profit and loss's own rows (finance.pl.rows). */
  key: string;
  kind: "line" | "total" | "profit";
  year: Cell;
  months: Cell[];
};

const ORDER = ["sales", "stock", "wages", "direct", "shared", "property", "ebitda"] as const;

export const budgetView = (rows: FinRow[], place: string | null, seesPay: boolean): PlView =>
  buildView(rows, { place, seesPay, inUse: () => (place === null ? [] : [place]) });

/** The groups of a view that the budget has lines for. A group nobody planned has no row: it is not £0. */
export function groupsOf(view: PlView): Pick<BudgetRow, "key" | "kind" | "year">[] {
  const has = new Set(
    view.sections.filter((s) => s.rows.some((r) => r.kind === "line")).map((s) => s.key),
  );
  const lines = view.sections.find((s) => s.key === "sales")!.rows.filter((r) => r.kind === "line");
  const terms = ["grossProfit", "gop", "ebitda"].flatMap((k) => findRow(view, k)?.terms ?? []);
  return [
    ...lines.map((r) => ({ key: r.key, kind: "line" as const, year: r.cell })),
    ...ORDER.flatMap<Pick<BudgetRow, "key" | "kind" | "year">>((key) => {
      if (key !== "sales" && key !== "ebitda") {
        const cell = terms.find((x) => x.key === key)?.cell;
        return cell && has.has(key) ? [{ key, kind: "line" as const, year: cell }] : [];
      }
      const row = findRow(view, key);
      return row
        ? [
            {
              key,
              kind: key === "ebitda" ? ("profit" as const) : ("total" as const),
              year: row.cell,
            },
          ]
        : [];
    }),
  ];
}

export function budgetTable(
  rows: FinRow[],
  months: string[],
  place: string | null,
  seesPay: boolean,
): BudgetRow[] {
  const by = months.map((m) =>
    groupsOf(
      budgetView(
        rows.filter((r) => r.month === m),
        place,
        seesPay,
      ),
    ),
  );
  return groupsOf(budgetView(rows, place, seesPay)).map((r) => ({
    ...r,
    months: by.map((list) => list.find((x) => x.key === r.key)!.year),
  }));
}

export const tableOf = (b: Budget, months: string[]) =>
  budgetTable(budgetRows(b.lines, b.location_id), months, b.location_id, b.sees_pay);

/** The change on a year before in tenths of a per cent; null when either is not known, or there was nothing. */
export const changeOf = (now: number | null, before: number | null) =>
  now === null || before === null || before <= 0
    ? null
    : (Math.sign(now - before) * Math.round((Math.abs(now - before) * 1000) / before)) / 10 || 0;

/**
 * The share of rooms sold and the average rate of the year, from what drives the room sales. null unless every month
 * has them: an average over some months is not the year's.
 */
export function roomFigures(b: Pick<Budget, "drivers" | "lines">) {
  const rooms = b.lines.filter((l) => l.line === "sales_rooms");
  if (rooms.length !== 12 || rooms.some((l) => l.how !== "drivers" || l.amount_pence === null))
    return null;
  let nights = 0;
  let sold = 0;
  let sales = 0;
  for (const l of rooms) {
    const [a, s] = SALES_DRIVERS.sales_rooms.map(
      (d) => b.drivers.find((x) => x.driver === d && x.month === l.month)?.value ?? 0,
    );
    nights += a * daysIn(l.month);
    sold += (a * daysIn(l.month) * s) / 10_000;
    sales += l.amount_pence!;
  }
  if (!nights || !sold) return null;
  return {
    soldTenths: Math.round((sold * 1000) / nights) / 10,
    ratePence: Math.round(sales / sold),
  };
}

/** A cell of the table in £ thousands: a decimal below one thousand, and never 0 for something that is there. */
export function thousands(pence: number, under: string): string {
  const size = Math.abs(pence);
  const sign = pence < 0 ? "\u2212" : "";
  if (size === 0) return "0";
  if (size < 5_000) return sign + under;
  const n =
    size < 99_950
      ? (Math.round(size / 10_000) / 10).toFixed(1)
      : COUNT.format(Math.round(size / 100_000));
  return sign + n;
}
const COUNT = new Intl.NumberFormat("en-GB");
/** Below a million a year the table has whole pounds, so a small business doesn't read decimals. */
export const inThousands = (sales: number | null) => (sales ?? 0) >= 100_000_000;
export const wholePounds = (pence: number, under: string): string =>
  pence !== 0 && Math.abs(pence) < 50
    ? (pence < 0 ? "\u2212" : "") + under
    : (pence < 0 ? "\u2212" : "") + COUNT.format(Math.round(Math.abs(pence) / 100));
