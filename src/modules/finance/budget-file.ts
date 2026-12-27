import type { Section, Cell as FileCell } from "@/lib/report-file/model";
import { linesOf, BUDGET_PARTS, type Budget, type BudgetArea, type LineYear } from "./budget";
import { parseAmount } from "./import/parse";
import { periodOfHeading } from "./import/period";
import { formatMonth } from "./months";
import { amountWords, noneWords, shareOf, type Say } from "./pl-words";
import type { BudgetRow } from "./budget-table";
import { LINE_KEYS, lineSection, type Area, type LineKey } from "./statement";

/**
 * A budget as a spreadsheet, and back. The first table is the one to change: every line as it was typed, before any rise.
 * The same sheet is read again; a line that still says what the budget says is left alone. Pure.
 */
const AREAS = [...BUDGET_PARTS, "shared", "business"] as const;

/** What stands in the sheet for a month: what was typed, or what the line comes to when it is worked out. */
const shown = (l: LineYear) => l.months.map((m) => (l.how === "typed" ? m.base : m.amount));

export function linesSection(t: Say, b: Budget, months: string[]): Section {
  return {
    heading: t("budgets.file.lines"),
    columns: [
      { label: t("budgets.file.part"), width: 1.5 },
      { label: t("budgets.file.line"), width: 2 },
      ...months.map((m) => ({ label: formatMonth(m), kind: "pence" as const })),
    ],
    rows: linesOf(b).map((l) => [
      t(`areas.${l.area}`),
      t(`lines.${l.line}`),
      ...shown(l).map<FileCell>((p, i) =>
        l.months[i].status === "hidden" ? t("pl.words.hidden") : p,
      ),
    ]),
  };
}

export function summarySection(
  t: Say,
  rows: BudgetRow[],
  months: string[],
  name: (r: BudgetRow) => string,
): Section {
  return {
    heading: t("budgets.table.title"),
    columns: [
      { label: t("pl.line"), width: 2 },
      ...months.map((m) => ({ label: formatMonth(m), kind: "pence" as const })),
      { label: t("budgets.table.year"), kind: "pence" },
      { label: t("pl.ofSales"), kind: "percent" },
    ],
    rows: rows.map((r) => [
      name(r),
      ...r.months.map<FileCell>((c) => c.pence ?? amountWords(t, c)),
      r.year.pence ?? amountWords(t, r.year),
      r.year.margin === "known"
        ? shareOf(r.year.marginBp!)
        : r.year.margin === "hidden"
          ? t("pl.words.hidden")
          : noneWords(t, "total"),
    ]),
  };
}

export type SheetLine = { area: BudgetArea; line: LineKey; months: (number | null)[] };
export type SheetProblem =
  | { problem: "noTable" | "empty" | "unquoted" }
  | { problem: "months" | "unknown" | "twice" | "amount"; names: string[] };

const plain = (v: string | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
const same = (a: string, b: string) => plain(a).toLowerCase() === plain(b).toLowerCase();

/**
 * Reads the first table with a "Line" column and the twelve months of the year. Every row under it is a line of a budget, or the
 * file is refused with the row's name: nothing is left out in silence.
 */
export function readBudgetSheet(
  t: Say,
  rows: string[][],
  months: string[],
): { lines: SheetLine[] } | SheetProblem {
  const head = rows.findIndex((r) => r.some((c) => same(c, t("budgets.file.line"))));
  if (head < 0) return { problem: "noTable" };
  const header = rows[head];
  const lineAt = header.findIndex((c) => same(c, t("budgets.file.line")));
  const partAt = header.findIndex((c) => same(c, t("budgets.file.part")));
  const at = months.map((m) =>
    header.findIndex((c) => {
      const p = plain(c) ? periodOfHeading(plain(c)) : null;
      return p !== null && typeof p === "object" && p.month === m;
    }),
  );
  const absent = months.filter((_, i) => at[i] < 0);
  if (absent.length) return { problem: "months", names: absent.map(formatMonth) };

  const lines: SheetLine[] = [];
  const problems = { unknown: [] as string[], twice: [] as string[], amount: [] as string[] };
  for (const r of rows.slice(head + 1)) {
    // The table ends at an empty row; what follows is another one.
    if (r.every((c) => !plain(c))) break;
    // Its heading, where the empty rows are gone.
    if (partAt === 0 && r.slice(1).every((c) => !plain(c))) break;
    // 1,200.00 without quotes in a comma-separated file: the months would be read one place out.
    if (r.slice(header.length).some((c) => plain(c))) return { problem: "unquoted" };
    const words = plain(r[lineAt]);
    const part = partAt < 0 ? "" : plain(r[partAt]);
    const name = [part, words].filter(Boolean).join(", ") || "?";
    const line = LINE_KEYS.find((k) => !k.startsWith("memo_") && same(t(`lines.${k}`), words));
    const section = line && lineSection(line);
    const area: BudgetArea | undefined =
      section === "sales"
        ? (line!.slice(6) as Area)
        : (AREAS.find((a) => same(t(`areas.${a}`), part)) ?? (part ? undefined : "shared"));
    if (!line || !area || section === "memo" || section === "unmatched") {
      problems.unknown.push(name);
      continue;
    }
    if (lines.some((l) => l.line === line && l.area === area)) {
      problems.twice.push(name);
      continue;
    }
    const cells = at.map((i) => plain(r[i]));
    // Hidden amounts come back as they went out.
    if (cells.some((c) => same(c, t("pl.words.hidden")))) continue;
    const amounts = cells.map((c) => parseAmount(c));
    if (amounts.some((a) => !a.ok)) problems.amount.push(name);
    else lines.push({ area, line, months: amounts.map((a) => (a.ok ? a.pence : null)) });
  }
  for (const key of ["unknown", "twice", "amount"] as const)
    if (problems[key].length) return { problem: key, names: problems[key] };
  return lines.length ? { lines } : { problem: "empty" };
}

/** The lines of a sheet that say something else than the budget does. */
export function changedLines(b: Pick<Budget, "lines">, sheet: SheetLine[]) {
  const now = new Map(linesOf(b).map((l) => [`${l.area}:${l.line}`, l]));
  return sheet.flatMap((s) => {
    const l = now.get(`${s.area}:${s.line}`);
    if (l && shown(l).every((p, i) => p === s.months[i])) return [];
    return [{ ...s, seen: l?.seen ?? null }];
  });
}
