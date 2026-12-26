import type { Cell as FileCell, ReportFile, Section } from "@/lib/report-file/model";
import {
  howWords,
  marginName,
  rowName,
  rowNotes,
  shareWords,
  amountWords,
  type Say,
} from "./pl-words";
import {
  extraRows,
  findRow,
  type Cell,
  type PlRow,
  type PlSection,
  type PlView,
} from "./profit-loss";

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
  period: string;
  beforePeriod: string;
  several: boolean;
  part?: boolean;
};

const amount = (t: Say, c: Cell): FileCell => c.pence ?? amountWords(t, c);
const share = (t: Say, c: Cell): FileCell =>
  c.margin === "known" ? Math.round(c.marginBp! / 10) / 10 : shareWords(t, c);

export function profitLossSections(t: Say, input: FileInput): Section[] {
  const { view, before, period, beforePeriod, several } = input;
  const earlier = (row: PlRow): [FileCell, FileCell] => {
    if (!before) return [t("pl.failed"), t("pl.failed")];
    const found = findRow(before, row.key);
    return found ? [amount(t, found.cell), share(t, found.cell)] : [t("pl.none"), t("pl.none")];
  };
  const columns = (first?: string): Section["columns"] => [
    ...(first ? [{ label: first, width: 2 }] : []),
    { label: t("pl.line"), width: 2 },
    { label: period, kind: "pence" as const },
    { label: t("pl.ofSales"), kind: "percent" as const },
    { label: beforePeriod, kind: "pence" as const },
    { label: t("pl.beforeShare", { period: beforePeriod }), kind: "percent" as const },
    { label: t("pl.file.note"), width: 3 },
  ];
  const line = (row: PlRow): FileCell[] => [
    rowName(t, row),
    amount(t, row.cell),
    share(t, row.cell),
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
    t("pl.none"),
    t("pl.none"),
    amount(t, row.cell),
    share(t, row.cell),
    "",
  ];
  const rows: FileCell[][] = [];
  const problems: (number[] | undefined)[] = [];
  const add = (section: string | null, row: PlRow, cells: FileCell[]) => {
    rows.push(section ? [section, ...cells] : cells);
    const open =
      row.kind === "line" && ["missing", "not_connected", "choose_source"].includes(row.cell.word);
    problems.push(open ? [section ? 2 : 1] : undefined);
  };
  for (const s of view.sections) {
    const heading = t(`pl.sections.${s.key}`);
    const extra = before ? extraRows(view, before, s.key as PlSection) : [];
    const own = [...s.rows];
    // The figure of a section stands last, after every line it adds up.
    const tail = own.findIndex((r) => r.kind !== "line");
    const at = tail < 0 ? own.length : tail;
    for (const r of own.slice(0, at)) add(heading, r, line(r));
    for (const r of extra) add(heading, { ...r, cell: { ...r.cell, word: "ok" } }, only(r));
    for (const r of own.slice(at)) add(heading, r, line(r));
  }
  const title = (words: string) => (input.name ? `${input.name}: ${words}` : words);
  const sections: Section[] = [
    { heading: title(t("pl.title")), columns: columns(t("pl.file.part")), rows, problems },
  ];
  if (view.parts.length)
    sections.push({
      heading: title(t("pl.partsTitle")),
      columns: columns(),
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
    const { missing, heldByBusiness, notes } = view.statement;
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
