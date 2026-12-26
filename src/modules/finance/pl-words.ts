import { formatPence } from "@/core/money";
import { formatMonth } from "./months";
import { PARTS, type Cell, type PlRow, type Term } from "./profit-loss";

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
export const rowName = (t: Say, row: PlRow) =>
  row.kind === "line" && row.key !== "pay"
    ? t(`lines.${row.key}`)
    : isPart(row.key)
      ? t(`areas.${row.key}`)
      : t(`pl.rows.${row.key}`);
export const termName = (t: Say, term: Term) => t(`pl.rows.${term.key}`);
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

/** What has to be said about a row besides its amount. `months`: name them, when the page shows more than one. */
export function rowNotes(t: Say, row: PlRow, months = false): string[] {
  const c = row.cell;
  const notes: string[] = [];
  if (row.kind === "line") {
    for (const reason of c.reasons) notes.push(t(`hidden.${reason}`));
    if (EXPLAINED.has(c.word)) notes.push(t(`pl.meta.${c.word}`));
    if (months && c.months.length)
      notes.push(t("pl.meta.months", { months: c.months.map(formatMonth).join(", ") }));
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
/** The amount less the budget. Hidden when either is; not known when either is. */
export function differenceWords(t: Say, now: Cell, plan: Cell | undefined): string {
  if (now.word === "hidden" || plan?.word === "hidden") return t("pl.words.hidden");
  if (now.pence === null || plan?.pence === null) return t("pl.budget.unknown");
  return signedPence(now.pence - (plan?.pence ?? 0));
}
