// The business's own columns for its payroll product: which headings, in which order, filled with which figure.
// Not a copy of any product's format: a person copies the headings from the product's own template or an old file.
// Pure; Core. The figures are passed in as text by the caller.
import { csvCell } from "@/lib/csv-cell";
import { parseCsv } from "@/lib/spreadsheet-parse";

/** Everything a column can hold, in the order of the ordinary file. The database accepts the same names. */
export const PAYROLL_FIGURES = [
  "payroll_id",
  "name",
  "pay_type",
  "contracted_hours",
  "rota_hours",
  "paid_hours",
  "training_hours",
  "leave_hours",
  "rate",
  "worked_gross",
  "training_gross",
  "leave_gross",
  "gross",
  "holiday_basis",
  "rolled_up",
  "sick_days",
  "ssp_days",
  "ssp",
  "salary",
  "holiday_rate",
  "holiday_weeks",
  "holiday_pay",
  "bonus",
  "tips",
  "period_from",
  "period_to",
] as const;
export type PayrollFigure = (typeof PAYROLL_FIGURES)[number];

/** `key` empty: the column is there and stays blank. */
export type PayrollColumn = { heading: string; key: PayrollFigure | "" };
export const MAX_COLUMNS = 60;

/** One header row, then one row a person; nothing else, so a payroll product can read it. */
export function chosenColumnsExporter(layout: readonly PayrollColumn[]) {
  return {
    key: "own_columns",
    vendorFormat: false,
    contentType: "text/csv; charset=utf-8",
    render(rows: readonly Partial<Record<PayrollFigure, string | number | null>>[]) {
      const lines = [
        layout.map((c) => csvCell(c.heading)),
        ...rows.map((r) => layout.map((c) => csvCell(c.key ? (r[c.key] ?? "") : ""))),
      ];
      return `\uFEFF${lines.map((l) => l.join(",")).join("\r\n")}\r\n`;
    },
  };
}

/** Bonuses or tips are in the file, and the layout has no column for them: money would be left out. */
export function columnsLeftOut(
  layout: readonly PayrollColumn[],
  totals: { bonus: number; tips: number },
) {
  return (["bonus", "tips"] as const).filter(
    (k) => totals[k] > 0 && !layout.some((c) => c.key === k),
  );
}

/** What stands between the columns of a line: a comma, a semicolon or a tab. */
export const separatorOf = (line: string) =>
  [",", ";", "\t"].reduce((a, b) => (line.split(b).length > line.split(a).length ? b : a));

/** The headings of a CSV or tab file: its first line with words. The other lines are not looked at. */
export function headingsFrom(text: string): string[] {
  const line =
    text
      .replace(/^\uFEFF/, "")
      .split(/\r\n|\r|\n/)
      .find((l) => l.replace(/[",;\t\s]/g, "")) ?? "";
  const sep = separatorOf(line);
  const cells = parseCsv(line, sep)[0] ?? [];
  while (cells.length && !cells.at(-1)!.trim()) cells.pop();
  return cells
    .slice(0, MAX_COLUMNS)
    .map((h, i) => h.trim().replace(/\s+/g, " ").slice(0, 80) || `Column ${i + 1}`);
}
