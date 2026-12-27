import { niceMax } from "@/components/charts/scale";
import type { SoFar } from "./month-so-far";
import { againstOf, groupOf, OVERVIEW_ROWS, type Against, type OverviewKey } from "./overview";
import type { Say } from "./pl-words";
import { isPartial, type Cell, type PlView } from "./profit-loss";
import type { LineKey } from "./statement";

/** Amounts, differences and scales of the first screens. Records keep their pennies; these pages don't. Pure. */

const GBP = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
});
const MINUS = "\u2212";
/** "£62,100", "−£7,500". */
export function pounds(pence: number): string {
  const n = Math.round(pence / 100);
  return `${n < 0 ? MINUS : ""}${GBP.format(Math.abs(n))}`;
}
/** "+£7,400". */
export const signedPounds = (pence: number) =>
  `${Math.round(pence / 100) > 0 ? "+" : ""}${pounds(pence)}`;
/** "£20k", for an axis. */
export const shortPounds = (pence: number) => {
  const n = Math.round(pence / 100);
  const [a, sign] = [Math.abs(n), n < 0 ? MINUS : ""];
  const of = (x: number) => String(Number(x.toFixed(1)));
  return a >= 1e6
    ? `${sign}£${of(a / 1e6)}m`
    : a >= 1000
      ? `${sign}£${of(a / 1000)}k`
      : `${sign}£${a}`;
};

export const cellPounds = (t: Say, c: Cell) =>
  c.pence === null ? t(`pl.words.${c.word}`) : pounds(c.pence);

/** The one wording of a difference: "£7,400 above", "£900 over". */
export function againstWords(
  t: Say,
  key: OverviewKey,
  pence: number,
  amount: (n: number) => string = pounds,
): string {
  if (Math.abs(pence) < 50 && amount === pounds) return t("overview.against.same");
  const profit = key === "sales" || key === "ebitda";
  const word =
    pence === 0 ? "same" : profit ? (pence > 0 ? "above" : "under") : pence > 0 ? "over" : "less";
  return t(`overview.against.${word}`, { amount: amount(Math.abs(pence)) });
}
export const VERDICT_TONE = { better: "good", worse: "bad", same: "quiet" } as const;

export type Change = {
  key: Exclude<OverviewKey, "ebitda">;
  /** What it adds to the profit, or takes from it, beside the budget; null when that is not known. */
  pence: number | null;
  against: Against;
  now: Cell;
};
/** Every group that either has something of. Together they are the difference of EBITDA. */
export function changesOf(now: PlView, plan: PlView): Change[] {
  const has = (v: PlView, key: OverviewKey) =>
    v.sections.some((s) => s.key === key && s.rows.some((r) => r.kind === "line"));
  return OVERVIEW_ROWS.flatMap((key) => {
    if (key === "ebitda" || (key !== "sales" && !has(now, key) && !has(plan, key))) return [];
    const cell = groupOf(now, key);
    const against = againstOf(key, cell, groupOf(plan, key));
    const pence =
      against.pence === null ? null : key === "sales" ? against.pence : -against.pence || 0;
    return [{ key, pence, against, now: cell }];
  });
}

/** The line of a group that is furthest over its budget. */
export function largestLine(
  now: PlView,
  plan: PlView,
  group: Exclude<OverviewKey, "sales" | "ebitda">,
): { line: LineKey | "pay"; pence: number } | null {
  const lines = (v: PlView) =>
    new Map(
      v.sections
        .filter((s) => s.key === group)
        .flatMap((s) => s.rows.filter((r) => r.kind === "line"))
        .map((r) => [r.key, r.cell]),
    );
  const [a, b] = [lines(now), lines(plan)];
  let most: { line: LineKey | "pay"; pence: number } | null = null;
  for (const [key, cell] of a) {
    if (cell.pence === null || isPartial(cell) || b.get(key)?.pence === null) continue;
    const pence = cell.pence - (b.get(key)?.pence ?? 0);
    if (pence > 0 && pence > (most?.pence ?? 0)) most = { line: key as LineKey | "pay", pence };
  }
  return most;
}

export type SalesTo = {
  /** The last day that is in, at the property that is furthest. */
  day: string;
  /** How many properties have it, of those that sell by day. */
  there: number;
  of: number;
  /** Days without sales before the last one of each property. */
  missing: number;
};
/** null: nothing is sold by day. */
export function salesTo(at: SoFar): SalesTo | null {
  const places = at.places.filter((p) => p.streams.length > 0 || p.missing.length > 0);
  if (!places.length) return null;
  const last = places.map((p) => p.lastDay).sort();
  const day = last.at(-1)!;
  return {
    day,
    there: last.filter((d) => d === day).length,
    of: places.length,
    missing: places.reduce((n, p) => n + p.missing.length, 0),
  };
}

/** An axis around £0 that holds every amount. */
export function trendScale(values: number[]): { min: number; max: number; ticks: number[] } {
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  if (low === 0) {
    const max = high === 0 ? 100_000 : niceMax(high);
    return { min: 0, max, ticks: [0, 1, 2, 3, 4].map((i) => (max * i) / 4) };
  }
  const step = niceMax((high - low) / 4);
  const [from, to] = [Math.floor(low / step), Math.ceil(high / step)];
  return {
    min: from * step,
    max: to * step,
    ticks: Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step || 0),
  };
}
