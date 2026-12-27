import { formatPence } from "@/core/money";
import { addMonths, formatMonth } from "./months";
import {
  findRow,
  gapsOf,
  isPartial,
  misplaced,
  PARTS,
  type Cell,
  type PlRow,
  type PlView,
  type Term,
} from "./profit-loss";
import { addsToProfit, lineSection, type LineKey, type StockLabel } from "./statement";

/** The words of the profit and loss, the same on the screen and in a download. `t` is the "finance" namespace. */
export type Say = (key: string, values?: Record<string, string | number>) => string;

/** One decimal, the same in a file as on the screen. Nothing is rounded here: marginBp() did, once. */
export const shareOf = (bp: number) => bp / 100 || 0;
export const formatShare = (bp: number) => `${shareOf(bp).toFixed(1)}%`;

export const amountWords = (t: Say, c: Cell) =>
  c.pence === null ? t(`pl.words.${c.word}`) : formatPence(c.pence);
export const shareWords = (t: Say, c: Cell) =>
  c.margin === "known" ? formatShare(c.marginBp!) : t(`pl.marginWords.${c.margin}`);

const isPart = (key: string) => (PARTS as readonly string[]).includes(key);
const isStock = (key: string) => key === "stock" || key.startsWith("stock_");
export const rowName = (t: Say, row: PlRow) =>
  row.kind === "line" && row.key !== "pay"
    ? t(`${isStock(row.key) && isUsed(row.cell) ? "used" : "lines"}.${row.key}`)
    : isPart(row.key)
      ? t(`areas.${row.key}`)
      : t(`pl.rows.${row.key}`);
export const termName = (t: Say, term: Term) =>
  term.key === "stock" ? stockName(t, term.cell) : t(`pl.rows.${term.key}`);
/** Stock that was counted is what was used, also when that is not known; anything else is what was bought. */
const isUsed = (c: Pick<Cell, "stock" | "word">) =>
  c.stock === "counted" || c.stock === "added" || c.word === "not_known";
export const stockName = (t: Say, c: Pick<Cell, "stock" | "word">) =>
  t(isUsed(c) ? "used.stock" : "pl.rows.stock");
/** Beside every gross profit and every line of stock. */
export const stockWords = (t: Say, c: { stock?: StockLabel | null }): string[] =>
  c.stock ? [t(`stockIs.${c.stock}`)] : [];
/** A profit of a part has the words of every part. */
const wordsKey = (row: PlRow) => (isPart(row.key) ? "partProfit" : row.key);
export const marginName = (t: Say, row: PlRow) => t(`pl.margins.${wordsKey(row)}`);
export const howWords = (t: Say, row: PlRow) => t(`pl.how.${wordsKey(row)}`);

const EXPLAINED = new Set([
  "missing",
  "not_connected",
  "choose_source",
  "held_by_business",
  "not_matched",
]);
/** What stands for an amount that only the other period has. A figure is worked out, so nobody could have entered it. */
export const noneWords = (t: Say, kind: PlRow["kind"]) =>
  t(kind === "line" ? "pl.none" : "pl.marginWords.no_sales");
/** What stands for the amount of a line that only the budget has: nobody was asked for it, so it isn't used or not in the accounts. */
export const emptyWords = (t: Say, row: PlRow, plan: PlView | null | undefined) =>
  row.kind === "line" && plan && findRow(plan, row.key) ? t("pl.nothing") : noneWords(t, row.kind);

/** "January 2026 to September 2026, November 2026": three months in a row are said as one. */
export function monthList(t: Say, months: string[]): string {
  const runs: string[][] = [];
  for (const m of [...months].sort()) {
    const run = runs.at(-1);
    if (run && addMonths(run.at(-1)!, 1) === m) run.push(m);
    else runs.push([m]);
  }
  return runs
    .flatMap((r) =>
      r.length > 2
        ? [t("pl.period", { from: formatMonth(r[0]), to: formatMonth(r.at(-1)!) })]
        : r.map(formatMonth),
    )
    .join(", ");
}

const names = (t: Say, lines: LineKey[]) => lines.map((k) => t(`lines.${k}`)).join(", ");
/** "Nothing entered for Marketing, Card fees." */
export const unenteredWords = (t: Say, lines: LineKey[]) =>
  t("pl.meta.unenteredLines", { lines: names(t, lines) });
/** "Not known: Drinks used." */
export const unknownWords = (t: Say, lines: LineKey[]) =>
  t("pl.meta.unknownLines", { lines: lines.map((k) => t(`used.${k}`)).join(", ") });
/** What an amount is without. */
export const withoutWords = (t: Say, c: Pick<Cell, "unentered" | "unknown">): string[] => [
  ...(c.unentered.length ? [unenteredWords(t, c.unentered)] : []),
  ...(c.unknown.length ? [unknownWords(t, c.unknown)] : []),
];
/** Why a row is not compared; none for a line that says it already. */
function unenteredWhy(t: Say, kind: PlRow["kind"], c: Cell, months: boolean): string | null {
  if (kind !== "line") return unenteredWords(t, c.unentered);
  if (months) return t("pl.meta.unenteredIn", { months: monthList(t, c.unenteredIn) });
  return c.word === "not_entered" ? null : t("pl.meta.unenteredSome");
}

/** What has to be said about a row besides its amount. `months`: name them, when the page shows more than one. */
export function rowNotes(t: Say, row: PlRow, months = false): string[] {
  const c = row.cell;
  const notes: string[] = [];
  if (row.kind === "line") {
    for (const reason of c.reasons) notes.push(t(`hidden.${reason}`));
    if (EXPLAINED.has(c.word)) notes.push(t(`pl.meta.${c.word}`));
    if (months && c.months.length)
      notes.push(t("pl.meta.months", { months: monthList(t, c.months) }));
  } else {
    if (c.word === "hidden")
      notes.push(
        t(
          c.reasons.every((r) => r === "accounts_not_matched")
            ? "pl.meta.holdsAccounts"
            : "pl.meta.holdsPay",
        ),
      );
    if (c.missing.length)
      notes.push(
        t("pl.meta.missingLines", { lines: c.missing.map((k) => t(`lines.${k}`)).join(", ") }),
      );
  }
  if (c.unentered.length) {
    const why = unenteredWhy(t, row.kind, c, months);
    if (why) notes.push(why);
  }
  if (c.word === "not_known") notes.push(t("pl.meta.not_known"));
  else if (c.unknown.length) notes.push(unknownWords(t, c.unknown));
  if (isStock(row.key) || row.key === "grossProfit") {
    const said = stockWords(t, c);
    notes.push(...said);
    if (said.length && c.stock !== "counted") return notes;
  }
  if (c.word === "estimate") notes.push(t("pl.words.estimate"));
  return notes;
}

/** "EBITDA margin: £42,000.00 ÷ £210,000.00 sales × 100 = 20.0%." */
export function howShare(t: Say, row: PlRow, sales: Cell): string {
  const { cell } = row;
  const margin = marginName(t, row);
  if (cell.margin === "known" && sales.pence !== null)
    return t("pl.how.share", {
      margin,
      amount: amountWords(t, cell),
      sales: formatPence(sales.pence),
      share: shareWords(t, cell),
    });
  if (cell.margin === "hidden") return t("pl.how.shareHidden", { margin });
  if (cell.margin === "no_sales") return t("pl.how.shareNone", { margin });
  return t("pl.how.shareUnknown", { margin });
}

/** A difference with its sign: "+£1,200.00", "−£12.00", "£0.00". */
export const signedPence = (pence: number) =>
  pence === 0 ? formatPence(0) : `${pence > 0 ? "+" : "\u2212"}${formatPence(Math.abs(pence))}`;

export type Difference = {
  /** The amount less the budget; null when it is not known or hidden. */
  pence: number | null;
  words: string;
  /** "£1,200.00 over", as on the first screens; why the two can't be compared; otherwise the same words when there is no amount. */
  verdict: string;
  tone?: "good" | "bad";
};
/**
 * One row against the budget. It counts as the profit counts it, so the rows add up to the totals: a cost that isn't used, or that
 * the business holds, is nothing spent. A missing amount, or a budgeted cost that nobody entered, leaves the row and the totals open.
 */
export function differenceOf(
  t: Say,
  view: PlView,
  /** null: only the budget has the row. */
  now: Cell | null,
  planView: PlView,
  row: Pick<PlRow, "key" | "kind">,
): Difference {
  const plan = findRow(planView, row.key)?.cell;
  const none = (words: string): Difference => ({ pence: null, words, verdict: words });
  if (now?.word === "hidden" || plan?.word === "hidden") return none(t("pl.words.hidden"));
  if (view.open) return none(t("pl.budget.open"));
  // Which cost it is, and in which months, stands in the notes of the row.
  if (now && isPartial(now)) return none(t("pl.budget.notCompared"));
  const elsewhere = misplaced(view, planView, row);
  if (elsewhere.length)
    return {
      pence: null,
      words: t("pl.budget.notAlike"),
      verdict: t("pl.budget.notAlikeWhy", {
        lines: elsewhere.map((k) => t(`lines.${k}`)).join(", "),
      }),
    };
  // A figure that one of the two does not have is not £0 there.
  if (row.kind === "profit" && !isPart(row.key) && (!now || !plan))
    return none(t("pl.budget.unknown"));
  const wages = row.key === "pay" ? ["wages", "employer_costs"] : [row.key];
  const open = view.empty || gapsOf(view).some((k) => wages.includes(k));
  const amount = now ? (now.word === "held_by_business" ? 0 : now.pence) : open ? null : 0;
  if (amount === null || plan?.pence === null) return none(t("pl.budget.unknown"));
  // Neither has any of it, and "on budget" would say that there is a budget.
  if (!plan && amount === 0) return none(t("pl.budget.notCompared"));
  const pence = amount - (plan?.pence ?? 0);
  const cost = row.kind === "line" && (row.key === "pay" || !addsToProfit(row.key as LineKey));
  const neutral =
    row.kind === "line" && row.key !== "pay" && lineSection(row.key as LineKey) === "unmatched";
  const key =
    pence === 0 ? "same" : cost ? (pence > 0 ? "over" : "less") : pence > 0 ? "above" : "under";
  return {
    pence,
    words: signedPence(pence),
    verdict: neutral
      ? t("pl.budget.unknown")
      : t(`overview.against.${key}`, { amount: formatPence(Math.abs(pence)) }),
    ...(neutral || pence === 0 ? {} : { tone: pence > 0 === !cost ? "good" : "bad" }),
  };
}

/** The budget of a row. A row that the budget has not says so: nobody could have entered it. */
export const planWord = (t: Say, plan: Cell | undefined) =>
  !plan
    ? t("pl.budget.absent")
    : plan.pence === null && plan.word !== "hidden"
      ? t("budgets.table.notFilled")
      : amountWords(t, plan);
