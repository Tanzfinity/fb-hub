import { findRow, isPartial, type Cell, type PlView } from "./profit-loss";
import { HIDDEN_REASONS } from "./statement";

/** The overview of a month: the groups of the profit and loss beside the budget, for the first screens. Pure. */
export const OVERVIEW_ROWS = [
  "sales",
  "stock",
  "wages",
  "direct",
  "shared",
  "property",
  "ebitda",
] as const;
export type OverviewKey = (typeof OVERVIEW_ROWS)[number];

export type Against = {
  /** The amount less the budget; null when one of them is not known, hidden or not whole, or when a budgeted cost in it is not entered. */
  pence: number | null;
  verdict: "better" | "worse" | "same" | null;
};

/** A group of the statement as its profits count it, so the rows add up to EBITDA. */
export function groupOf(view: PlView, key: OverviewKey): Cell {
  if (key === "sales" || key === "ebitda") return findRow(view, key)!.cell;
  const terms = ["grossProfit", "gop", "ebitda"].flatMap((k) => findRow(view, k)?.terms ?? []);
  return terms.find((x) => x.key === key)!.cell;
}

/** What the business pays for the property is nothing spent there. */
const counted = (c: Cell) => (c.word === "held_by_business" ? 0 : c.pence);

export function againstOf(key: OverviewKey, now: Cell, plan: Cell): Against {
  const [a, b] = [counted(now), counted(plan)];
  if (a === null || b === null || isPartial(now)) return { pence: null, verdict: null };
  const pence = a - b;
  const good = key === "sales" || key === "ebitda" ? pence : -pence;
  return { pence, verdict: pence === 0 ? "same" : good > 0 ? "better" : "worse" };
}

/** Why something on the page is hidden, each reason once; messages: finance.hidden. */
export function hiddenReasons(views: (PlView | null | undefined)[]): string[] {
  const found = new Set(
    views.flatMap((v) => (v ? OVERVIEW_ROWS.flatMap((k) => groupOf(v, k).reasons) : [])),
  );
  return HIDDEN_REASONS.filter((r) => found.has(r));
}
