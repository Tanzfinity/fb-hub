import { MAX_PENCE } from "../money";
import { addMonths, monthOf } from "../months";
import { effectOf, isIncome, kindOfHeading, kindOfName, type Match } from "./match";
import {
  longerWords,
  periodOfHeading,
  periodVerdict,
  readTitles,
  type OneMonth,
  type Period,
} from "./period";

/**
 * Reads a table of accounts from any accounting package: rows of text in, accounts by month out. Pure, and used
 * on the server and in the preview.
 *
 *  - Every amount is text that is read as a number. A cell that is not one stops the file: it is never £0.
 *  - Totals and results ("Total income", "Net profit") never count as accounts. They are listed as left out,
 *    and the last result is what the accounts must agree to.
 *  - The file says how it prints costs in its own total: plain amounts, minus signs, or sales with minus signs.
 *    Whichever agrees is used (readAmounts).
 *  - A year can pass for a month, and the numbers do not show it. So the person always says that it is one month, and
 *    is shown what in the file speaks against it (period.ts, looksAddedUp).
 */

export const ACCOUNTS_MAX_ROWS = 5000;
/** Room for the matches beside the file in one request (a request can hold 1 MB). */
export const ACCOUNTS_MAX_BYTES = 700 * 1024;
export const ACCOUNTS_MAX_MONTHS = 24;
const NAME_MAX = 200;
const CODE_MAX = 40;
/** The table's headings are looked for in this many rows. */
const HEADINGS_WITHIN = 30;
/** A total without the word "total" is looked for beside at most this many rows. */
const LONGEST_GROUP = 200;

export type LeftOutReason =
  "total" | "result" | "equalsRows" | "said" | "noName" | "noAmount" | "percent" | "headings";
export type ColumnReason = "later" | "empty" | "notMonth" | "otherMonth" | "yearToDate" | "notRead";
export type AccountRow = {
  /** What a match is remembered by. */
  key: string;
  code: string;
  name: string;
  /** The heading or type it stands under, as the file has it. */
  heading: string | null;
  kind: "income" | "cost" | null;
  /** As printed, by month. With debit and credit columns: credit less debit. */
  amounts: Record<string, number>;
};
export type ParsedAccounts = {
  accounts: AccountRow[];
  months: string[];
  leftOut: { name: string; why: LeftOutReason }[];
  leftOutColumns: { name: string; why: ColumnReason }[];
  /**
   * The keys of accounts that may be totals, with nothing in the file to settle it. They count, and nothing can be
   * saved until a person has said which they are (answered).
   */
  questions: string[];
  /** The file's own total: a result (profit), or the sum of a plain list. */
  own: { type: "result" | "sum"; amounts: Record<string, number> } | null;
  /** The columns say which way each amount goes. */
  debitCredit: boolean;
  /** What in the file speaks of a longer period, in its own words. */
  signs: string[];
  /** The months look like the year so far. */
  addedUp: boolean;
};
export type ParseProblem = {
  problem:
    | "empty"
    | "tooManyRows"
    | "tooManyMonths"
    | "noAmounts"
    | "severalAmounts"
    | "noMonth"
    | "notOneMonth"
    | "onlyYearToDate"
    | "onlyTotal"
    /** `names`: the month of the title and the month that was chosen, as yyyy-mm-01. */
    | "titleMonth"
    /** `names`: the month of the title and that of the column. */
    | "titleColumn"
    | "monthsWithoutYear"
    | "sameMonthTwice"
    | "monthNotInFile"
    | "onlyLater"
    | "unreadableAmount"
    | "decimals"
    /** More cells than headings: 1,234 without quotes in a file with commas between the cells. */
    | "splitAmounts"
    | "noAccounts";
  names?: string[];
};

// Cells --------------------------------------------------------------------------------

const clean = (v: string | undefined) =>
  (v ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Nothing (null) is never £0. Cr takes away and Dr adds, as a ledger prints them. */
/**
 * More than two decimals is not rounded: 1.234 is a thousand where points separate thousands. (The reader has already
 * put the number cells of an .xlsx in whole pence.)
 */
export function parseAmount(
  cell: string,
): { ok: true; pence: number | null } | { ok: false; why?: "decimals" } {
  let text = clean(cell).replace(/[\u2212\u2012\u2013\u2014]/g, "-");
  if (text === "" || text === "-") return { ok: true, pence: null };
  let sign = 1;
  const side = /\s*(cr|dr)\.?$/i.exec(text);
  if (side) {
    text = text.slice(0, side.index);
    if (side[1].toLowerCase() === "cr") sign = -1;
  }
  text = text.replace(/(?:£|\uFFFD|GBP)\s*/i, "");
  const inBrackets = /^\((.*)\)$/.exec(text.trim());
  if (inBrackets) text = inBrackets[1];
  text = text.trim();
  const minus = /^-|-$/.test(text);
  if (minus) text = text.replace(/^-\s*|\s*-$/, "");
  if (minus || inBrackets) sign = -sign;
  // What is left of a sum in a spreadsheet, such as 1.4e-14
  if (/^\d(?:\.\d+)?e-\d+$/i.test(text)) return { ok: true, pence: 0 };
  const m = /^(\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)?(?:\.(\d*))?$/.exec(text);
  if (!m || (!m[1] && !m[2])) return { ok: false };
  const parts = (m[2] ?? "").padEnd(2, "0");
  if (parts.length > 2) return { ok: false, why: "decimals" };
  const pence = Number((m[1] ?? "0").replace(/[, ]/g, "")) * 100 + Number(parts);
  if (pence > MAX_PENCE) return { ok: false };
  return { ok: true, pence: pence === 0 ? 0 : sign * pence };
}

// Rows ---------------------------------------------------------------------------------

const TOTAL = /^(?:sub[\s-]?|grand\s+)?totals?\b|\b(?:sub[\s-]?)?totals?$/i;
const RESULT =
  /^(?:gross|net|operating|trading)\s+(?:operating\s+|trading\s+)?(?:profit|loss|income|surplus|deficit|margin|earnings|result)\b|^(?:profit|loss|surplus|deficit)(?:\s*[/(&]|\s+and\s+loss\b|\s+(?:for|before|after|on ordinary)\b|$)|^(?:ebitda?|gop)\b|^earnings before\b/i;
/** The whole name is a result: "Net profit before tax", never "Trading income" or "Net income from rooms". */
const PLAIN_RESULT =
  /^(?:total\s+)?(?:(?:gross|net|operating|trading|overall)\s+)*(?:profit|loss|surplus|deficit|earnings|margin|result)(?:\s*[/&(]\s*(?:loss|profit|deficit|surplus)\s*\)?|\s+(?:and|or)\s+loss)?(?:\s*%|\s+(?:for|before|after|on ordinary|margin)\b.*)?$|^net\s+(?:operating\s+|trading\s+)?income(?:\s+(?:for|before|after)\b.*)?$|^(?:ebitda?|gop)\b|^earnings before\b/i;
/** A section that any profit and loss has: its total says nothing about one account. */
const ANY_SECTION =
  /^(?:(?:other|direct|operating|administrative|admin|overhead|indirect|less|cost of)\s+)*(?:income|sales|turnover|revenues?|takings|costs?|goods sold|expens\w+|overheads?|expenditure|purchases)$/i;
/** What a total closes when its section has no heading: "Total administrative costs". */
const SECTION =
  /(?:^|\s)(?:income|sales|turnover|revenues?|takings|costs?|goods sold|expens\w+|overheads?|expenditure|purchases|assets|liabilities)$/i;
const totalOf = (name: string) =>
  name
    .replace(/^(?:sub[\s-]?|grand\s+)?totals?\b(?:\s+(?:for|of)\b)?|\b(?:sub[\s-]?)?totals?$/gi, "")
    .replace(/^[\s:-]+|[\s:-]+$/g, "");
const sectionOf = (heading: string) => keyOf(heading).replace(/^(?:less|add|plus)\b[\s:]*/, "");
/** Whether the name alone settles that a row without a code is a total or a result. */
function isPlainTotal(name: string, headings: ReadonlySet<string>) {
  if (PLAIN_RESULT.test(name)) return true;
  if (!TOTAL.test(name)) return false;
  const of = totalOf(name);
  return of === "" || SECTION.test(of) || headings.has(sectionOf(of));
}
/** The same for a row that equals the one account above it: that can be chance, unless it names the account's section. */
function closesOne(name: string, above: Item) {
  if (PLAIN_RESULT.test(name)) return true;
  const of = totalOf(name);
  return (
    of === "" || ANY_SECTION.test(of) || sectionOf(of) === sectionOf(above.heading ?? "") // its own heading
  );
}
const isLoss = (name: string) =>
  /\b(?:loss|deficit)\b/i.test(name) &&
  !/\b(?:profit|income|surplus)\b|\(\s*(?:loss|deficit)/i.test(name);

type Column = { at: number; name: string };
type Layout = {
  /** The first row of the table. */
  from: number;
  amounts: { at: number; month: string | null; side?: "debit" | "credit" }[];
  other: Column[];
  toDate: Column[];
  code: number | null;
  name: number | null;
  type: number | null;
  /** The columns that can hold the name. */
  labels: number[];
  signs: string[];
  /** The month of the amounts, for a file whose columns do not name one. */
  month: string | null;
  isHeaded: boolean;
};

const LABEL = /\b(?:accounts?|name|description|nominal|category|code|n\/c|type)\b/i;
const CODE = /\bcode\b|^n\/c$|^nominal$|\bnumber\b|^no\.?$|^ref/i;
const TYPE = /\b(?:type|class|group|category|section)\b/i;
const AMOUNT =
  /^(?:amounts?|balance|value|net|actual|this (?:month|period)|month|period|£|\(£\))(?:\s*\(?£\)?)?$/i;
const ANY_AMOUNT = /^total$/i;
const ONE_MONTH = /^(?:this |current )?month(?:\s*\(?£\)?)?$/i;
const BARE_MONTH =
  /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i;
/** Words above the headings that belong to their columns ("Month", "Year to date") are looked for in this many rows. */
const ABOVE = 3;

const isMonth = (p: Period | null): p is OneMonth => typeof p === "object" && p !== null;
const PERCENT = /%|\bper ?cent(?:age)?\b/i;

function layoutOf(cells: string[][], chosen: string | null): Layout | ParseProblem {
  const isNumber = (v: string) => {
    const a = parseAmount(v);
    return a.ok && a.pence !== null && !/^20\d{2}$/.test(v);
  };
  let best = { score: 0, row: -1 };
  let bare = false;
  cells.slice(0, HEADINGS_WITHIN).forEach((row, i) => {
    if (row.some((v) => isNumber(v) && !periodOfHeading(v))) return;
    const right = row.slice(1);
    // "Sales, 2026" is an account with £2,026
    const heads = !row[0] || LABEL.test(row[0]);
    const amounts =
      right
        .map((v) => {
          if (/^20\d{2}$/.test(v)) return heads ? 0.5 : 0;
          return periodOfHeading(v) ? 1 : longerWords(v) ? 0.5 : 0;
        })
        .reduce<number>((a, b) => a + b, 0) +
      right.filter((v) => /^(?:debits?|credits?|dr|cr)$/i.test(v)).length * 2 +
      right.filter((v) => AMOUNT.test(v) || ANY_AMOUNT.test(v)).length;
    // "Month:" and "December" beside it are a title
    if (right.some((v, at) => BARE_MONTH.test(v) && !/^month:?$/i.test(row[at]))) bare = true;
    if (amounts === 0) return;
    const score = amounts + (row.some((v) => LABEL.test(v)) ? 1 : 0);
    if (score >= best.score) best = { score, row: i };
  });
  const head = best.row >= 0 ? cells[best.row] : [];
  const from = best.row + 1;
  const body = cells.slice(from);
  const width = Math.max(0, ...cells.map((r) => r.length));
  const holds = Array.from({ length: width }, () => 0);
  for (const row of body) row.forEach((v, i) => (holds[i] += isNumber(v) ? 1 : 0));

  const columns = Array.from({ length: width }, (_, at) => ({
    at,
    name: head[at] ?? "",
    period: at > 0 ? (periodOfHeading(head[at] ?? "") ?? longerWords(head[at] ?? "")) : null,
  }));

  // What stands above: titles, and words that belong to the columns under them ("Month", "Year to date")
  const toDateAbove = new Set<number>();
  const firstAmount = cells.findIndex((r) => r.slice(1).some(isNumber));
  const titles = cells
    .slice(0, best.row >= 0 ? best.row : Math.max(0, firstAmount))
    .map((row, i) => {
      const right = row.flatMap((v, at) => (at > 0 && v ? [at] : []));
      if (best.row - i > ABOVE) return row;
      right.forEach((at, n) => {
        if (periodOfHeading(row[at]) !== "toDate") return;
        for (let k = at; k < (right[n + 1] ?? width); k++) toDateAbove.add(k);
      });
      return row.map((v, at) => (toDateAbove.has(at) ? "" : v));
    });
  // "To:, 31/12/2026" straight above the amounts looks like a heading, and a title can stand in the first cell.
  const isTitle = /^(?:date )?(?:from|to|period|date)\b/i.test(head[0] ?? "");
  titles.push(isTitle ? head : head.slice(0, 1));
  // Above every month it is about the whole table, and tells no columns apart.
  const isAll = columns.every((c) => !isMonth(c.period) || toDateAbove.has(c.at));
  if (isAll && columns.some((c) => isMonth(c.period)) && toDateAbove.size) {
    toDateAbove.clear();
    titles.push(...cells.slice(Math.max(0, best.row - ABOVE), best.row));
  }
  const above = readTitles(titles);
  const toDate = columns.filter((c) => c.period === "toDate" || toDateAbove.has(c.at));
  const usable = columns.filter((c) => !toDate.includes(c));
  const months = usable.flatMap((c) =>
    isMonth(c.period) ? [{ ...c.period, at: c.at, name: c.name }] : [],
  );
  const longer = usable.filter((c) => c.period === "longer");
  const debit = usable.filter((c) => /^(?:debits?|dr)$/i.test(c.name));
  const credit = usable.filter((c) => /^(?:credits?|cr)$/i.test(c.name));
  let amounts: Layout["amounts"];
  let column: "month" | "total" | null = null;
  if (debit.length || credit.length) {
    if (debit.length !== 1 || credit.length !== 1) return { problem: "severalAmounts" };
    amounts = [
      { at: debit[0].at, month: null, side: "debit" },
      { at: credit[0].at, month: null, side: "credit" },
    ];
  } else if (months.length) {
    // Four weeks over two months are the month that was chosen.
    const isThere = months.some((c) => c.month === chosen);
    amounts = months.map((c) => ({
      at: c.at,
      month: !isThere && chosen && c.also.includes(chosen) ? chosen : c.month,
    }));
  } else {
    if (bare) return { problem: "monthsWithoutYear" };
    const named = usable.filter((c) => AMOUNT.test(c.name));
    const total = usable.filter((c) => ANY_AMOUNT.test(c.name));
    const numbers = usable.filter(
      (c) => c.at > 0 && holds[c.at] > 0 && !CODE.test(c.name) && !PERCENT.test(c.name),
    );
    const pick = named.length ? named : total.length ? total : longer.length ? [] : numbers;
    if (pick.length === 0 && longer.length)
      return { problem: "notOneMonth", names: longer.map((c) => c.name) };
    if (pick.length === 0) return { problem: toDate.length ? "onlyYearToDate" : "noAmounts" };
    if (pick.length > 1) return { problem: "severalAmounts" };
    amounts = [{ at: pick[0].at, month: null }];
    column = ONE_MONTH.test(pick[0].name) ? "month" : pick === total ? "total" : null;
  }
  const verdict = periodVerdict({
    titles: above,
    columns: amounts[0].side ? [] : months,
    column,
    chosen,
  });
  if ("refuse" in verdict) return { problem: verdict.refuse, names: verdict.names };
  const used = new Set(amounts.map((a) => a.at));
  const labels = Math.min(...used);
  // Amounts left of the ones that are read (another property, a budget) are not names or codes.
  const all = columns.filter((c) => c.at < labels && !toDate.includes(c));
  const isFigure = (v: string) => isNumber(v) || /^[-(]?[\d.,]+\s*%\)?$/.test(v);
  const holdsWords = (at: number) => body.some((r) => r[at] && !isFigure(r[at]));
  const mostlyNumbers = (at: number) =>
    2 * body.filter((r) => isFigure(r[at] ?? "")).length > body.filter((r) => r[at]).length;
  const firstWords = all.find((c) => !CODE.test(c.name) && holdsWords(c.at))?.at ?? labels;
  const notNames = all.filter(
    (c) => c.at > firstWords && !CODE.test(c.name) && mostlyNumbers(c.at),
  );
  const before = all.filter((c) => !notNames.includes(c));
  const looksLikeCode = (at: number) => {
    const values = body.map((r) => r[at] ?? "").filter(Boolean);
    return (
      values.length > 0 && values.filter((v) => /^\d{2,8}$/.test(v)).length > values.length / 2
    );
  };
  const code =
    before.find((c) => CODE.test(c.name) && !/name/i.test(c.name) && before.length > 1) ??
    before.find((c) => before.length > 1 && looksLikeCode(c.at));
  const rest = before.filter((c) => c !== code);
  const type = rest.length > 1 ? rest.find((c) => TYPE.test(c.name)) : undefined;
  const name = rest.find((c) => c !== type && /\b(?:accounts?|name|description)\b/i.test(c.name));
  return {
    from,
    amounts,
    toDate: toDate.map(titled),
    other: columns
      .filter(
        (c) =>
          (c.at > labels || notNames.includes(c)) &&
          !used.has(c.at) &&
          !toDate.includes(c) &&
          (c.name || holds[c.at] > 0),
      )
      .map(titled),
    code: code?.at ?? null,
    name: name?.at ?? null,
    type: type?.at ?? null,
    labels: before.map((c) => c.at),
    signs: verdict.signs,
    month: verdict.month,
    isHeaded: best.row >= 0,
  };
}
const titled = ({ at, name }: Column): Column => ({ at, name });

/** `asks`: it may be a total. */
type Item = AccountRow & { block: number; asks: boolean; all: number[] };
type Line = {
  row: number;
  code: string;
  name: string;
  type: string | null;
  amounts: (number | null)[];
  /** In every month of the file, also those that are not read. */
  all: number[];
};

const add = (list: Record<string, number>, month: string, pence: number) => {
  list[month] = (list[month] ?? 0) + pence;
};

/**
 * `month`: the only month to read, or the month of a file that does not name one. `today`: later months are plans
 * and are left out. `unquoted`: a comma file whose thousands are not in quotes, so 1,200 is two cells.
 */
export function parseAccounts(
  input: string[][],
  {
    today,
    month: chosen,
    unquoted = false,
  }: { today: string; month: string | null; unquoted?: boolean },
): ParsedAccounts | ParseProblem {
  const cells = input.map((r) => r.map(clean)).filter((r) => r.some((v) => v !== ""));
  if (cells.length === 0) return { problem: "empty" };
  if (cells.length > ACCOUNTS_MAX_ROWS + 1) return { problem: "tooManyRows" };
  const layout = layoutOf(cells, chosen);
  if ("problem" in layout) return layout;

  const debitCredit = layout.amounts.some((a) => a.side);
  const named = layout.amounts.some((a) => a.month);
  const month = named ? chosen : layout.month;
  if (!named && !month) return { problem: "noMonth" };
  const now = monthOf(today);
  const notRead: { at: number; name: string; why: ColumnReason }[] = [];
  const head = cells[layout.from - 1] ?? [];
  let columns = layout.amounts.map((a) => ({ ...a, month: a.month ?? month! }));
  if (named) {
    columns = columns.filter((c) => {
      const why = month && c.month !== month ? "otherMonth" : c.month > now ? "later" : null;
      if (why) notRead.push({ at: c.at, name: head[c.at], why });
      return !why;
    });
    if (columns.length === 0) return { problem: month ? "monthNotInFile" : "onlyLater" };
    const twice = columns.find((c, i) => columns.findIndex((x) => x.month === c.month) !== i);
    if (twice) return { problem: "sameMonthTwice", names: [head[twice.at]] };
    if (columns.length > ACCOUNTS_MAX_MONTHS) return { problem: "tooManyMonths" };
  } else if (month! > now) return { problem: "onlyLater" };

  const every = layout.amounts
    .flatMap((a) => (a.month ? [{ at: a.at, month: a.month }] : []))
    .sort((a, b) => (a.month < b.month ? -1 : 1));

  // Rows of the table, as text and amounts
  const leftOut: ParsedAccounts["leftOut"] = [];
  const unreadable: string[] = [];
  const decimals: string[] = [];
  const split: string[] = [];
  const lines: Line[] = [];
  cells.slice(layout.from).forEach((row, i) => {
    const words = row.map((v, at) => (layout.labels.includes(at) ? v : ""));
    let code = layout.code === null ? "" : (words[layout.code] ?? "");
    const type = layout.type === null ? null : words[layout.type] || null;
    const spare = words.filter((v, at) => v && at !== layout.code && at !== layout.type).at(-1);
    let name = (layout.name !== null && words[layout.name]) || spare || "";
    const joined = /^(\d{3,8})\s*[-:.\u2013\u2014]?\s+(\D.*)$/.exec(name);
    if (!code && joined) [, code, name] = joined;
    if (!name) [name, code] = [code, ""];
    const values = columns.map((c) => row[c.at] ?? "");
    // The headings again, at the top of a new page
    const again = (v: string) => isMonth(periodOfHeading(v)) || /^(?:debit|credit)$/i.test(v);
    if (values.some(again) && values.every((v) => !v || again(v))) return;
    if (values.some((v) => /%$/.test(v)) && values.every((v) => !v || /%$|^[-\u2013]$/.test(v))) {
      leftOut.push({ name, why: RESULT.test(name) ? "result" : "percent" });
      return;
    }
    const read = values.map(parseAmount);
    if (read.some((a) => !a.ok)) {
      const long = read.every((a) => a.ok || a.why === "decimals");
      (long ? decimals : unreadable).push(name || code || "?");
      return;
    }
    // A cell without a heading, right of the names: an amount was cut before it.
    if (unquoted && layout.isHeaded && row.some((v, at) => v && !head[at] && at > columns[0].at))
      split.push(name || code || "?");
    lines.push({
      row: i,
      code: code.slice(0, CODE_MAX),
      name: name.slice(0, NAME_MAX),
      type,
      amounts: read.map((a) => (a.ok ? a.pence : null)),
      all: every.map((c) => {
        const a = parseAmount(row[c.at] ?? "");
        return Math.abs((a.ok && a.pence) || 0);
      }),
    });
  });
  if (split.length) return { problem: "splitAmounts", names: split.slice(0, 5) };
  if (unreadable.length) return { problem: "unreadableAmount", names: unreadable.slice(0, 5) };
  if (decimals.length) return { problem: "decimals", names: decimals.slice(0, 5) };

  // Months without a single amount are not months of £0.
  const kept = columns.map((c, at) => at).filter((at) => lines.some((l) => l.amounts[at]));
  if (named)
    columns.forEach((c, at) => {
      if (!kept.includes(at)) notRead.push({ at: c.at, name: head[c.at], why: "empty" });
    });
  notRead.push(
    ...layout.other.map((c) => ({ ...c, why: (named ? "notMonth" : "notRead") as ColumnReason })),
  );
  notRead.push(...layout.toDate.map((c) => ({ ...c, why: "yearToDate" as const })));
  const leftOutColumns = notRead
    .sort((a, b) => a.at - b.at)
    .map(({ name, why }) => ({ name, why }));
  const months = [...new Set(kept.map((at) => columns[at].month))].sort();
  /** One amount for each month: with debit and credit columns, credit less debit. */
  const byMonth = (l: Line) => {
    const out: Record<string, number> = {};
    for (const at of kept) {
      const v = l.amounts[at];
      if (v !== null) add(out, columns[at].month, columns[at].side === "debit" ? -v : v);
    }
    return out;
  };

  // Which rows are accounts
  let heading: string | null = null;
  let kind: AccountRow["kind"] = null;
  let closed = true;
  let lastResult: { name: string; amounts: Record<string, number> } | null = null;
  let lastTotal: { row: number; amounts: Record<string, number> } | null = null;
  const totals = lines.filter((l) => TOTAL.test(l.name) || RESULT.test(l.name)).length;
  const headings = new Set<string>();
  const items: Item[] = [];
  let block = 0;
  lines.forEach((l, i) => {
    const empty = l.amounts.every((v) => v === null);
    if (empty && !l.code && l.name) {
      const says = kindOfHeading(l.name);
      if (says || closed) kind = says;
      heading = l.name;
      headings.add(sectionOf(l.name));
      closed = false;
      block++;
      return;
    }
    const amounts = byMonth(l);
    const named = TOTAL.test(l.name) || RESULT.test(l.name);
    const plain = named && !l.code && isPlainTotal(l.name, headings);
    const rows = named ? rowsAbove(items, amounts, months) : 0;
    const total = rows === 1 && !l.code ? closesOne(l.name, items.at(-1)!) : plain || rows > 1;
    const asks = named && !total && items.length > 0;
    const why = !l.name
      ? "noName"
      : total && RESULT.test(l.name)
        ? "result"
        : total
          ? "total"
          : Object.values(amounts).every((v) => v === 0)
            ? "noAmount"
            : null;
    if (why) {
      leftOut.push({ name: l.name, why });
      if (why === "result") {
        lastResult = { name: l.name, amounts };
        kind = null;
        heading = null;
      }
      if (why === "total") {
        lastTotal = { row: i, amounts };
        // The section is over: what follows without a heading could be anything.
        kind = null;
        heading = null;
      }
      if (why === "result" || why === "total") {
        closed = true;
        block++;
      }
      return;
    }
    const under = l.type ?? heading;
    items.push({
      key: "",
      code: l.code,
      name: l.name,
      heading: under,
      kind: l.type ? kindOfHeading(l.type) : kind,
      amounts,
      block,
      asks,
      all: l.all,
    });
  });
  if (items.length === 0) return { problem: "noAccounts" };

  // The file's own total: its last result, or the total at the end of a plain list
  const result = lastResult as { name: string; amounts: Record<string, number> } | null;
  const total = lastTotal as { row: number; amounts: Record<string, number> } | null;
  let own: ParsedAccounts["own"] = null;
  if (result) {
    const turn = isLoss(result.name);
    own = {
      type: "result",
      amounts: Object.fromEntries(
        months.map((m) => {
          const v = result.amounts[m] ?? 0;
          // In two columns a profit is printed on the side that makes them equal, so its side says nothing.
          return [m, turn && v > 0 ? -v : v];
        }),
      ),
    };
  } else if (total && total.row === lines.length - 1 && totals === 1) {
    own = {
      type: "sum",
      amounts: Object.fromEntries(months.map((m) => [m, total.amounts[m] ?? 0])),
    };
  }

  const build = (rows: Item[]): ParsedAccounts => ({
    ...withKeys(rows),
    months,
    leftOut,
    leftOutColumns,
    own,
    debitCredit,
    signs: layout.signs,
    addedUp: looksAddedUp(
      rows.map((x) => x.all),
      every.map((c) => c.month),
    ),
  });
  const agrees = (p: ParsedAccounts) =>
    readAmounts(p, () => null).months.every((m) => m.difference === 0);
  const all = build(items);
  // When the file's own total agrees, it has answered.
  if (own && agrees(all)) return { ...all, questions: [] };
  if (own && all.questions.length) {
    const without = build(items.filter((x) => !x.asks));
    if (without.accounts.length && agrees(without))
      return {
        ...without,
        leftOut: [
          ...leftOut,
          ...items.filter((x) => x.asks).map((x) => ({ name: x.name, why: "total" as const })),
        ],
      };
  }
  // A row that equals the rows beside it may be a total without the word.
  for (const least of [2, 1]) {
    const doubles = equalToRows(items, months, least);
    if (doubles.size === 0) continue;
    if (own) {
      const without = build(items.filter((x) => !doubles.has(x)));
      if (without.accounts.length && agrees(without))
        return {
          ...without,
          questions: [],
          leftOut: [
            ...leftOut,
            ...[...doubles].map((x) => ({ name: x.name, why: "equalsRows" as const })),
          ],
        };
    }
    if (least === 2) return build(items.map((x) => (doubles.has(x) ? { ...x, asks: true } : x)));
  }
  return all;
}

export type Answer = "account" | "total";
/** The accounts once a person has said which of the questions are totals. Nothing else can be taken out. */
export function answered(p: ParsedAccounts, answers: Record<string, Answer>): ParsedAccounts {
  const totals = p.accounts.filter(
    (a) => p.questions.includes(a.key) && answers[a.key] === "total",
  );
  return {
    ...p,
    accounts: p.accounts.filter((a) => !totals.includes(a)),
    leftOut: [...p.leftOut, ...totals.map((a) => ({ name: a.name, why: "said" as const }))],
    questions: p.questions.filter((key) => !Object.hasOwn(answers, key)),
  };
}

/** How many accounts straight above add up to these amounts, in every month; or all of them, income less costs. */
function rowsAbove(items: Item[], amounts: Record<string, number>, months: string[]): number {
  const equal = (sum: number[]) => months.every((m, k) => sum[k] === (amounts[m] ?? 0));
  const sum = months.map(() => 0);
  for (let n = 1; n <= Math.min(LONGEST_GROUP, items.length); n++) {
    months.forEach((m, k) => (sum[k] += items[items.length - n].amounts[m] ?? 0));
    if (equal(sum)) return n;
  }
  const result = months.map((m) =>
    items.reduce((t, x) => t + (x.kind === "income" ? 1 : -1) * (x.amounts[m] ?? 0), 0),
  );
  return equal(result) ? items.length : 0;
}

/**
 * Perhaps each column is the year so far: three months or more in which no account ever falls and one rises, or a
 * month in which every account drops at once, as when a new year starts.
 */
function looksAddedUp(rows: number[][], every: string[]) {
  if (rows.length < 2) return false;
  const used = every.flatMap((month, at) => (rows.some((r) => r[at]) ? [{ month, at }] : []));
  let falls = 0;
  let rises = 0;
  for (let i = 1; i < used.length; i++) {
    const [before, now] = [used[i - 1], used[i]];
    const fell = rows.filter((r) => r[now.at] < r[before.at]).length;
    if (fell === rows.length && now.month === addMonths(before.month, 1)) return true;
    falls += fell;
    rises += rows.filter((r) => r[now.at] > r[before.at]).length;
  }
  return used.length > 2 && falls === 0 && rises > 0;
}

const keyOf = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/** Gives each account its key and adds up an account that is printed twice in one section. */
function withKeys(items: Item[]): { accounts: AccountRow[]; questions: string[] } {
  const asked = new Set<string>();
  const headings = new Map<string, Set<string>>();
  const base = (x: AccountRow) => keyOf(`${x.code} ${x.name}`);
  for (const x of items) {
    const set = headings.get(base(x)) ?? new Set();
    set.add(keyOf(x.heading ?? ""));
    headings.set(base(x), set);
  }
  const found = new Map<string, AccountRow>();
  for (const { block, asks, all, ...x } of items) {
    void [block, all];
    const key =
      headings.get(base(x))!.size > 1 ? `${base(x)} | ${keyOf(x.heading ?? "")}` : base(x);
    if (asks) asked.add(key.slice(0, 450));
    const same = found.get(key);
    if (!same) found.set(key, { ...x, key: key.slice(0, 450), amounts: { ...x.amounts } });
    else for (const [m, v] of Object.entries(x.amounts)) add(same.amounts, m, v);
  }
  return { accounts: [...found.values()], questions: [...asked] };
}

/** Rows equal, in every month, to the sum of at least `least` rows straight after or before them in their block. */
function equalToRows<T extends AccountRow & { block: number }>(
  items: T[],
  months: string[],
  least: number,
): Set<T> {
  const found = new Set<T>();
  const at = (x: T, m: string) => x.amounts[m] ?? 0;
  items.forEach((x, i) => {
    for (const step of [1, -1]) {
      const sum = months.map(() => 0);
      for (let n = 1; n <= LONGEST_GROUP; n++) {
        const y = items[i + step * n];
        if (!y || y.block !== x.block) break;
        months.forEach((m, k) => (sum[k] += at(y, m)));
        if (n >= least && months.every((m, k) => sum[k] === at(x, m))) {
          // The parent, not the last of its rows
          if (!found.has(items[i + step * n])) found.add(x);
          break;
        }
      }
    }
  });
  return found;
}

// Which way the amounts go -------------------------------------------------------------

export type Mode = "printed" | "signed" | "ledger";
export type ReadRow = AccountRow & {
  /** What each amount does to the profit (match.ts, effectOf, when `assumed`). */
  assumed: boolean;
};
export type MonthSum = {
  month: string;
  total: number;
  own: number | null;
  difference: number | null;
};

/**
 * What each account does to the profit, and each month against the file's own total. `lineOf`: the match of an
 * account, needed only where the file does not say whether it is income or a cost.
 */
export function readAmounts(
  p: ParsedAccounts,
  lineOf: (key: string) => Match | null,
): { mode: Mode; rows: ReadRow[]; months: MonthSum[] } {
  const as = (mode: Mode) => {
    const rows = p.accounts.map((a): ReadRow => {
      const turn = mode === "ledger" || (mode === "printed" && a.kind !== "income");
      return {
        ...a,
        assumed: mode === "printed" && a.kind === null,
        amounts: Object.fromEntries(
          Object.entries(a.amounts).map(([m, v]) => [m, turn && v !== 0 ? -v : v]),
        ),
      };
    });
    const months = p.months.map((month): MonthSum => {
      const total = rows.reduce(
        (t, r) => t + readEffect(r.amounts[month] ?? 0, r.assumed, lineOf(r.key)?.line ?? null),
        0,
      );
      const printed = p.own?.amounts[month] ?? null;
      if (printed === null) return { month, total, own: null, difference: null };
      let own = printed;
      if (p.own!.type === "sum" && !p.debitCredit) {
        // The total of a plain list adds up what is printed, whichever way it goes.
        const sum = p.accounts.reduce((t, a) => t + (a.amounts[month] ?? 0), 0);
        own = total + (printed - sum);
      } else if ((mode === "ledger" || p.debitCredit) && total === -printed) own = total;
      return { month, total, own, difference: total - own };
    });
    return { mode, rows, months };
  };
  if (p.debitCredit) return as("signed");
  const tries = (["printed", "signed", "ledger"] as const).map(as);
  const agree = (t: (typeof tries)[number]) => t.months.filter((m) => m.difference === 0).length;
  const most = Math.max(...tries.map(agree));
  const best = tries.filter((t) => agree(t) === most);
  const sum = (income: boolean) =>
    p.accounts
      .filter((a) => {
        const line = lineOf(a.key)?.line ?? null;
        const kind = a.kind ?? (line ? (isIncome(line) ? "income" : "cost") : kindOfName(a.name));
        return kind === (income ? "income" : "cost");
      })
      .flatMap((a) => Object.values(a.amounts))
      .reduce((t, v) => t + v, 0);
  const usual: Mode =
    sum(true) < 0 && sum(false) > 0
      ? "ledger"
      : sum(true) > 0 && sum(false) < 0
        ? "signed"
        : "printed";
  return best.find((t) => t.mode === usual) ?? best[0];
}

/** What is left out by the person stays in the check against the file, or it would never agree. */
export function readEffect(pence: number, assumed: boolean, line: string | null) {
  return line === "left_out" ? pence : effectOf(pence, assumed, line);
}
