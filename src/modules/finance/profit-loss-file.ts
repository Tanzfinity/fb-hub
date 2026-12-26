import type { Cell as FileCell, ReportFile, Section } from "@/lib/report-file/model";
import {
  howWords,
  noneWords,
  marginName,
  rowName,
  rowNotes,
  shareOf,
  shareWords,
  amountWords,
  differenceWords,
  type Say,
} from "./pl-words";
import { gapsOf, extraRows, findRow, type Cell, type PlRow, type PlView } from "./profit-loss";

/**
 * The profit and loss as a report: the rows, words and hidden figures of the page, and nothing else. A figure without an
 * amount has its word in the amount column, so a file never has an empty cell or £0 for something unknown. Pure.
 */
export type FileInput = {
  /** Heads the tables when a report has more than one property. */
  name?: string;
  view: PlView;
  /** The same months a year before; null when they did not load. */
  before: PlView | null;
  /** The approved budget of these months; null: there is none, and the file has no columns for it. */
  plan?: PlView | null;
  several: boolean;
  part?: boolean;
};

const amount = (t: Say, c: Cell): FileCell => c.pence ?? amountWords(t, c);
const share = (t: Say, c: Cell): FileCell =>
  c.margin === "known" ? shareOf(c.marginBp!) : shareWords(t, c);

export function profitLossSections(t: Say, input: FileInput): Section[] {
  const { view, before, several, plan } = input;
  const planned = (row: PlRow, now: Cell | null): FileCell[] => {
    if (!plan) return [];
    const cell = findRow(plan, row.key)?.cell;
    const less = now ? differenceWords(t, now, cell) : null;
    return [
      cell
        ? (cell.pence ??
          (cell.word === "hidden" ? amountWords(t, cell) : t("budgets.table.notFilled")))
        : noneWords(t, row.kind),
      cell ? share(t, cell) : t("pl.marginWords.no_sales"),
      now && now.pence !== null && cell?.pence !== null
        ? now.pence - (cell?.pence ?? 0)
        : (less ?? t(cell?.word === "hidden" ? "pl.words.hidden" : "pl.budget.unknown")),
    ];
  };
  const earlier = (row: PlRow): [FileCell, FileCell] => {
    if (!before) return [t("pl.failed"), t("pl.failed")];
    const found = findRow(before, row.key);
    return found
      ? [amount(t, found.cell), share(t, found.cell)]
      : [noneWords(t, row.kind), t("pl.marginWords.no_sales")];
  };
  const columns: Section["columns"] = [
    { label: t("pl.line"), width: 2 },
    { label: t("pl.amount"), kind: "pence" },
    { label: t("pl.ofSales"), kind: "percent" },
    ...(plan
      ? ([
          { label: t("pl.budget.column"), kind: "pence" },
          { label: t("pl.file.budgetShare"), kind: "percent" },
          { label: t("pl.budget.difference"), kind: "pence" },
        ] as Section["columns"])
      : []),
    { label: t("pl.yearBefore"), kind: "pence" },
    { label: t("pl.file.beforeShare"), kind: "percent" },
    { label: t("pl.file.note"), width: 3 },
  ];
  const line = (row: PlRow): FileCell[] => [
    rowName(t, row),
    amount(t, row.cell),
    share(t, row.cell),
    ...planned(row, row.cell),
    ...earlier(row),
    [
      ...(row.kind === "profit" && !input.part && view.parts.indexOf(row) < 0
        ? [`${marginName(t, row)}: ${shareWords(t, row.cell)}.`]
        : []),
      ...rowNotes(t, row, several),
    ].join(" "),
  ];
  const only = (row: PlRow): FileCell[] => [
    rowName(t, row),
    noneWords(t, row.kind),
    t("pl.marginWords.no_sales"),
    ...planned(row, null),
    ...earlier(row),
    "",
  ];
  const rows: FileCell[][] = [];
  const problems: (number[] | undefined)[] = [];
  const add = (cells: FileCell[], problem = false) => {
    rows.push(cells);
    problems.push(problem ? [1] : undefined);
  };
  const isOpen = (r: PlRow) =>
    r.kind === "line" && ["missing", "not_connected", "choose_source"].includes(r.cell.word);
  for (const s of view.sections) {
    // The figure of a section stands last, after every line it adds up.
    const tail = s.rows.findIndex((r) => r.kind !== "line");
    const at = tail < 0 ? s.rows.length : tail;
    for (const r of s.rows.slice(0, at)) add(line(r), isOpen(r));
    const then = before ? extraRows(view, before, s.key) : [];
    const more = plan ? extraRows(view, plan, s.key) : [];
    for (const r of [...then, ...more.filter((x) => !then.some((y) => y.key === x.key))])
      add(only(r));
    for (const r of s.rows.slice(at)) add(line(r), isOpen(r));
  }
  const title = (words: string) => (input.name ? `${input.name}: ${words}` : words);
  const sections: Section[] = [{ heading: title(t("pl.title")), columns, rows, problems }];
  if (view.parts.length)
    sections.push({
      heading: title(t("pl.partsTitle")),
      columns,
      rows: view.parts.map(line),
    });
  return sections;
}

/** What to know before reading: gaps, hidden figures and the notes of the page. */
export function profitLossFindings(
  t: Say,
  inputs: FileInput[],
): NonNullable<ReportFile["findings"]> {
  const found: NonNullable<ReportFile["findings"]> = [];
  const add = (text: string, problem = false) => {
    if (!found.some((f) => f.text === text)) found.push(problem ? { text, problem } : { text });
  };
  for (const { name, view } of inputs) {
    const by = (text: string) => (name ? `${name}: ${text}` : text);
    const { heldByBusiness, notes } = view.statement;
    const missing = gapsOf(view);
    if (missing.length)
      add(
        by(t("pl.file.findGaps", { lines: missing.map((l) => t(`lines.${l}`)).join(", ") })),
        true,
      );
    if (
      [...view.sections.flatMap((s) => s.rows), ...view.parts].some((r) => r.cell.word === "hidden")
    )
      add(t("pl.file.findHidden"));
    if (heldByBusiness.length)
      add(by(t("pl.heldNote", { lines: heldByBusiness.map((l) => t(`lines.${l}`)).join(", ") })));
    for (const n of notes) add(t(`notes.${n}`));
  }
  return found;
}

const EXPLAINED = ["grossProfit", "gop", "ebitda", "profitBeforeTax", "netProfit"] as const;
export const profitLossGlossary = (t: Say): [string, string][] =>
  EXPLAINED.map((key) => {
    const row = { key, kind: "profit" } as PlRow;
    return [rowName(t, row), howWords(t, row)];
  });
