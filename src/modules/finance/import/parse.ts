import { MAX_PENCE } from "../money";
import { monthOf } from "../months";
import { effectOf, isIncome, kindOfHeading, kindOfName, type Match } from "./match";

/**
 * Reads a table of accounts from any accounting package: rows of text in, accounts by month out. Pure, and used
 * on the server and in the preview.
 *
 *  - Every amount is text that is read as a number. A cell that is not one stops the file: it is never £0.
 *  - Totals and results ("Total income", "Net profit") never count as accounts. They are listed as left out,
 *    and the last result is what the accounts must agree to.
 *  - The file says how it prints costs in its own total: plain amounts, minus signs, or sales with minus signs.
 *    Whichever agrees is used (readAmounts).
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
  "total" | "result" | "equalsRows" | "noName" | "noAmount" | "percent" | "headings";
export type ColumnReason = "later" | "empty" | "notMonth" | "otherMonth";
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
  /** Equal to the sum of the rows beside them, with nothing in the file to say which is right. */
  suspects: string[];
  /** The file's own total: a result (profit), or the sum of a plain list. */
  own: { type: "result" | "sum"; amounts: Record<string, number> } | null;
  /** The columns say which way each amount goes. */
  debitCredit: boolean;
};
export type ParseProblem = {
  problem:
    | "empty"
    | "tooManyRows"
    | "tooManyMonths"
    | "noAmounts"
    | "severalAmounts"
    | "noMonth"
    | "monthsWithoutYear"
    | "sameMonthTwice"
    | "monthNotInFile"
    | "onlyLater"
    | "unreadableAmount"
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
export function parseAmount(cell: string): { ok: true; pence: number | null } | { ok: false } {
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
  const parts = (m[2] ?? "").padEnd(3, "0");
  const pence =
    Number((m[1] ?? "0").replace(/[, ]/g, "")) * 100 +
    Number(parts.slice(0, 2)) +
    (parts[2] >= "5" ? 1 : 0);
  if (pence > MAX_PENCE) return { ok: false };
  return { ok: true, pence: pence === 0 ? 0 : sign * pence };
}

const NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const ONE = new RegExp(
  `^(?:\\d{1,2}(?:st|nd|rd|th)?[\\s-])?${MONTH}[\\s\\-/.']*((?:20)?\\d{2})$`,
  "i",
);
const BARE = new RegExp(`^${MONTH}$`, "i");

function oneMonth(text: string): string | null {
  const as = (y: string, m: number) =>
    m >= 1 && m <= 12 ? `${y.length === 2 ? `20${y}` : y}-${String(m).padStart(2, "0")}-01` : null;
  let m = ONE.exec(text);
  if (m) return as(m[2], NAMES.indexOf(m[1].slice(0, 3).toLowerCase()) + 1);
  m = /^(20\d{2})-(\d{1,2})(?:-\d{1,2})?$/.exec(text);
  if (m) return as(m[1], +m[2]);
  m = /^(?:(\d{1,2})[/.-])?(\d{1,2})[/.-](20\d{2}|\d{2})$/.exec(text);
  // 12/26 alone could be a day and a month
  if (m && (m[1] ? +m[1] >= 1 && +m[1] <= 31 : m[3].length === 4)) return as(m[3], +m[2]);
  return null;
}

/** The month a column heading names, or null. A range counts only inside one month. */
export function monthOfText(cell: string): string | null {
  const text = clean(cell)
    .replace(/[\u2012-\u2014]/g, "-")
    .replace(/^(?:for )?(?:the )?(?:month|period)?\s*(?:ended|ending|to)?\s+/i, "")
    .replace(/\s*(?:\(?£\)?|actuals?|gbp)$/i, "")
    .trim();
  const range = /^(.+?)\s+(?:-|to)\s+(.+)$/i.exec(text);
  if (!range) return oneMonth(text);
  const last = oneMonth(range[2]);
  const first = /^\d{1,2}$/.test(range[1]) ? last : oneMonth(range[1]);
  return first === last ? last : null;
}

// Rows ---------------------------------------------------------------------------------

const TOTAL = /^(?:sub[\s-]?|grand\s+)?totals?\b|\b(?:sub[\s-]?)?totals?$/i;
const RESULT =
  /^(?:gross|net|operating|trading)\s+(?:operating\s+|trading\s+)?(?:profit|loss|income|surplus|deficit|margin|earnings|result)\b|^(?:profit|loss|surplus|deficit)(?:\s*[/(&]|\s+and\s+loss\b|\s+(?:for|before|after|on ordinary)\b|$)|^(?:ebitda?|gop)\b|^earnings before\b/i;
const isLoss = (name: string) =>
  /\b(?:loss|deficit)\b/i.test(name) &&
  !/\b(?:profit|income|surplus)\b|\(\s*(?:loss|deficit)/i.test(name);

type Column = { at: number; name: string };
type Layout = {
  /** The first row of the table. */
  from: number;
  amounts: { at: number; month: string | null; side?: "debit" | "credit" }[];
  other: Column[];
  code: number | null;
  name: number | null;
  type: number | null;
  /** Columns before this one can hold the name. */
  labels: number;
};

const LABEL = /\b(?:accounts?|name|description|nominal|category|code|n\/c|type)\b/i;
const CODE = /\bcode\b|^n\/c$|^nominal$|\bnumber\b|^no\.?$|^ref/i;
const TYPE = /\b(?:type|class|group|category|section)\b/i;
const AMOUNT =
  /^(?:amounts?|balance|value|net|actual|this (?:month|period)|month|period|£|\(£\))(?:\s*\(?£\)?)?$/i;
const ANY_AMOUNT = /^total$|^(?:ytd|year to date)$/i;

function layoutOf(cells: string[][]): Layout | ParseProblem {
  const isNumber = (v: string) => {
    const a = parseAmount(v);
    return a.ok && a.pence !== null && !/^20\d{2}$/.test(v);
  };
  let best = { score: 0, row: -1 };
  let bare = false;
  cells.slice(0, HEADINGS_WITHIN).forEach((row, i) => {
    if (row.some((v) => isNumber(v) && !monthOfText(v))) return;
    const right = row.slice(1);
    const amounts =
      right.filter((v) => monthOfText(v)).length +
      right.filter((v) => /^(?:debits?|credits?|dr|cr)$/i.test(v)).length * 2 +
      right.filter((v) => AMOUNT.test(v) || ANY_AMOUNT.test(v)).length;
    if (right.filter((v) => BARE.test(v)).length) bare = true;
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
  const titled = (at: number): Column => ({ at, name: head[at] ?? "" });
  const columns = Array.from({ length: width }, (_, at) => titled(at));

  const months = columns.filter((c) => c.at > 0 && monthOfText(c.name));
  const debit = columns.filter((c) => /^(?:debits?|dr)$/i.test(c.name));
  const credit = columns.filter((c) => /^(?:credits?|cr)$/i.test(c.name));
  let amounts: Layout["amounts"];
  if (debit.length || credit.length) {
    if (debit.length !== 1 || credit.length !== 1) return { problem: "severalAmounts" };
    amounts = [
      { at: debit[0].at, month: null, side: "debit" },
      { at: credit[0].at, month: null, side: "credit" },
    ];
  } else if (months.length) {
    amounts = months.map((c) => ({ at: c.at, month: monthOfText(c.name) }));
  } else {
    if (bare) return { problem: "monthsWithoutYear" };
    const named = columns.filter((c) => AMOUNT.test(c.name));
    const total = columns.filter((c) => ANY_AMOUNT.test(c.name));
    const numbers = columns.filter((c) => c.at > 0 && holds[c.at] > 0 && !CODE.test(c.name));
    const pick = named.length ? named : total.length ? total : numbers;
    if (pick.length === 0) return { problem: "noAmounts" };
    if (pick.length > 1) return { problem: "severalAmounts" };
    amounts = [{ at: pick[0].at, month: null }];
  }
  const used = new Set(amounts.map((a) => a.at));
  const labels = Math.min(...used);
  const before = columns.filter((c) => c.at < labels);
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
    other: columns.filter((c) => c.at > labels && !used.has(c.at) && (c.name || holds[c.at] > 0)),
    code: code?.at ?? null,
    name: name?.at ?? null,
    type: type?.at ?? null,
    labels,
  };
}

type Line = {
  row: number;
  code: string;
  name: string;
  type: string | null;
  amounts: (number | null)[];
};

const add = (list: Record<string, number>, month: string, pence: number) => {
  list[month] = (list[month] ?? 0) + pence;
};

/**
 * `month`: the only month to read, or the month of a file that does not name one. `today`: later months are plans
 * and are left out.
 */
export function parseAccounts(
  input: string[][],
  { today, month }: { today: string; month: string | null },
): ParsedAccounts | ParseProblem {
  const cells = input.map((r) => r.map(clean)).filter((r) => r.some((v) => v !== ""));
  if (cells.length === 0) return { problem: "empty" };
  if (cells.length > ACCOUNTS_MAX_ROWS + 1) return { problem: "tooManyRows" };
  const layout = layoutOf(cells);
  if ("problem" in layout) return layout;

  const debitCredit = layout.amounts.some((a) => a.side);
  const named = layout.amounts.some((a) => a.month);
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

  // Rows of the table, as text and amounts
  const leftOut: ParsedAccounts["leftOut"] = [];
  const unreadable: string[] = [];
  const lines: Line[] = [];
  cells.slice(layout.from).forEach((row, i) => {
    const words = row.slice(0, layout.labels);
    let code = layout.code === null ? "" : (words[layout.code] ?? "");
    const type = layout.type === null ? null : words[layout.type] || null;
    const spare = words.filter((v, at) => v && at !== layout.code && at !== layout.type).at(-1);
    let name = (layout.name !== null && words[layout.name]) || spare || "";
    const joined = /^(\d{3,8})\s*[-:.\u2013\u2014]?\s+(\D.*)$/.exec(name);
    if (!code && joined) [, code, name] = joined;
    if (!name) [name, code] = [code, ""];
    const values = columns.map((c) => row[c.at] ?? "");
    // The headings again, at the top of a new page
    if (values.some((v) => monthOfText(v) || /^(?:debit|credit)$/i.test(v))) {
      if (values.every((v) => !v || monthOfText(v) || /^(?:debit|credit)$/i.test(v))) return;
    }
    if (values.some((v) => /%$/.test(v)) && values.every((v) => !v || /%$|^[-\u2013]$/.test(v))) {
      leftOut.push({ name, why: RESULT.test(name) ? "result" : "percent" });
      return;
    }
    const read = values.map(parseAmount);
    if (read.some((a) => !a.ok)) {
      unreadable.push(name || code || "?");
      return;
    }
    lines.push({
      row: i,
      code: code.slice(0, CODE_MAX),
      name: name.slice(0, NAME_MAX),
      type,
      amounts: read.map((a) => (a.ok ? a.pence : null)),
    });
  });
  if (unreadable.length) return { problem: "unreadableAmount", names: unreadable.slice(0, 5) };

  // Months without a single amount are not months of £0.
  const kept = columns.map((c, at) => at).filter((at) => lines.some((l) => l.amounts[at]));
  if (named)
    columns.forEach((c, at) => {
      if (!kept.includes(at)) notRead.push({ at: c.at, name: head[c.at], why: "empty" });
    });
  notRead.push(...layout.other.map((c) => ({ ...c, why: "notMonth" as const })));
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
  type Item = AccountRow & { block: number };
  const items: Item[] = [];
  let block = 0;
  lines.forEach((l, i) => {
    const empty = l.amounts.every((v) => v === null);
    if (empty && !l.code && l.name) {
      const says = kindOfHeading(l.name);
      if (says || closed) kind = says;
      heading = l.name;
      closed = false;
      block++;
      return;
    }
    const amounts = byMonth(l);
    const why = !l.name
      ? "noName"
      : RESULT.test(l.name)
        ? "result"
        : TOTAL.test(l.name)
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
      if (why === "total") lastTotal = { row: i, amounts };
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

  const build = (accounts: Item[]): ParsedAccounts => ({
    accounts: withKeys(accounts),
    months,
    leftOut,
    leftOutColumns,
    suspects: [],
    own,
    debitCredit,
  });
  const agrees = (p: ParsedAccounts) =>
    readAmounts(p, () => null).months.every((m) => m.difference === 0);
  const all = build(items);
  if (own && agrees(all)) return all;
  // A row that equals the rows beside it may be a total without the word.
  for (const least of [2, 1]) {
    const doubles = equalToRows(items, months, least);
    if (doubles.size === 0) continue;
    if (own) {
      const without = build(items.filter((x) => !doubles.has(x)));
      if (without.accounts.length && agrees(without))
        return {
          ...without,
          leftOut: [
            ...leftOut,
            ...[...doubles].map((x) => ({ name: x.name, why: "equalsRows" as const })),
          ],
        };
    }
    if (least === 2) all.suspects = [...doubles].map((x) => x.name);
  }
  return all;
}

const keyOf = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/** Gives each account its key and adds up an account that is printed twice in one section. */
function withKeys(items: (AccountRow & { block: number })[]): AccountRow[] {
  const headings = new Map<string, Set<string>>();
  const base = (x: AccountRow) => keyOf(`${x.code} ${x.name}`);
  for (const x of items) {
    const set = headings.get(base(x)) ?? new Set();
    set.add(keyOf(x.heading ?? ""));
    headings.set(base(x), set);
  }
  const found = new Map<string, AccountRow>();
  for (const { block, ...x } of items) {
    void block;
    const key =
      headings.get(base(x))!.size > 1 ? `${base(x)} | ${keyOf(x.heading ?? "")}` : base(x);
    const same = found.get(key);
    if (!same) found.set(key, { ...x, key: key.slice(0, 450), amounts: { ...x.amounts } });
    else for (const [m, v] of Object.entries(x.amounts)) add(same.amounts, m, v);
  }
  return [...found.values()];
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
function readEffect(pence: number, assumed: boolean, line: string | null) {
  return line === "left_out" ? pence : effectOf(pence, assumed, line);
}
