import { parseCsv } from "./spreadsheet-parse";

/**
 * Text files of amounts, as accounting software and Excel write them in any country: commas, semicolons or tabs
 * between the cells, and a point or a comma before the pence. Pure. The whole file decides, never one row: "1.234,50"
 * read the wrong way is a different amount, so a file that uses both ways is refused.
 */
export type AmountTable =
  | { rows: string[][]; /** 1,200 has become two cells (isUnquoted). */ unquoted: boolean }
  | { problem: "mixedDecimals"; /** The rows, by name. */ names: string[] };

const NAMED = 5;
/** A number with its sign, brackets, currency or percentage around it. */
const NUMBER =
  /^([\s(£€\uFFFD-]*(?:GBP|EUR)?[\s(-]*)(\d[\d.,\s\u00a0']*)([\s)%€-]*(?:cr|dr)?\.?)$/i;
const core = (cell: string) =>
  NUMBER.exec(cell.trim())?.[2]
    .trim()
    .replace(/\u00a0/g, " ") ?? null;
/** 12,5 / 1.234,50 / 1 234,50 */
const COMMA = /^(?:\d+|\d{1,3}(?:[. ]\d{3})+),\d{1,2}$/;
/** 12.5 / 1,234.50 */
const POINT = /^(?:\d+|\d{1,3}(?:[, ]\d{3})+)\.\d{1,2}$/;
/** 1,234: a thousand with points as decimals, and nothing sensible with commas. */
const COMMA_THOUSANDS = /^\d{1,3}(?:,\d{3})+$/;

/** The separator that splits the most rows into the same number of cells. */
function separatorOf(text: string): string {
  let best = { by: ",", same: 0, amounts: 0 };
  for (const by of [",", ";", "\t"]) {
    const rows = parseCsv(text, by);
    const counts = new Map<number, number>();
    for (const r of rows) if (r.length > 1) counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
    const same = Math.max(0, ...counts.values());
    const amounts = rows.filter((r) => r.length > 1 && core(r.at(-1)!) !== null).length;
    // As regular as the one before: commas inside the amounts of a semicolon file are.
    if (same > best.same || (same > 0 && same === best.same && amounts >= best.amounts))
      best = { by, same, amounts };
  }
  return best.by;
}

export function readAmountTable(input: string): AmountTable {
  let text = input.replace(/^\uFEFF/, "");
  // Excel's own first line
  const told = /^sep=(.)\r?\n/i.exec(text);
  if (told) text = text.slice(told[0].length);
  const by = told?.[1] ?? separatorOf(text);
  const rows = parseCsv(text, by);
  const unquoted = by === "," && isUnquoted(text);
  const nameOf = (r: string[]) => r.find((c) => c.trim() !== "")!.trim();
  // The first column holds names and codes.
  const having = (words: RegExp) =>
    rows.filter((r) => r.slice(1).some((c) => words.test(core(c) ?? "")));
  const commas = having(COMMA);
  if (commas.length === 0) return { rows, unquoted };
  const others = [...having(POINT), ...having(COMMA_THOUSANDS)];
  if (others.length)
    return {
      problem: "mixedDecimals",
      names: [...new Set([commas[0], ...others].map(nameOf))].slice(0, NAMED),
    };
  return {
    unquoted,
    rows: rows.map((r) =>
      r.map((cell, at) => {
        const found = at > 0 ? NUMBER.exec(cell.trim()) : null;
        if (!found) return cell;
        const n = found[2].trim().replace(/\u00a0/g, " ");
        if (!COMMA.test(n) && !/^\d{1,3}(?:[. ]\d{3})+$/.test(n)) return cell;
        return `${found[1]}${n.replace(/[. ]/g, "").replace(",", ".")}${found[3]}`;
      }),
    ),
  };
}

/**
 * Whether amounts of a comma file can be cut at the comma of their thousands: 1,200 without quotes is two cells.
 * A file that puts such amounts in quotes does so for all.
 */
export const isUnquoted = (text: string) => !/"[^"\n]*\d,\d{3}[^"\n]*"/.test(text);
