/**
 * A report as plain data, independent of file format: the same object becomes a CSV,
 * an Excel workbook or a PDF (Reports Part B, 10/12/2026). Text is already translated
 * and dates already formatted (DD/MM/YYYY) by the route that builds it.
 */
export type Cell = string | number | null;

/** How a column's values are shown. `pence` cells hold integer pence. */
export type ColumnKind = "text" | "number" | "pence" | "percent";

export type Column = {
  label: string;
  kind?: ColumnKind;
  /** Relative width in the PDF (default 1). */
  width?: number;
};

export type Section = {
  heading?: string;
  columns: Column[];
  rows: Cell[][];
  /** Shown in the PDF when there are no rows. */
  empty?: string;
  /**
   * Cells outside their limits, by row: `problems[i]` lists the column indexes of row i to show
   * in red (owner, 10/12/2026). The row should also name the problem in words (WCAG 1.4.1).
   */
  problems?: (number[] | undefined)[];
  /** A totals row shown after the rows, in bold. */
  total?: Cell[];
  /** Column indexes of the totals row to show in red. */
  totalProblems?: number[];
};

/** A key finding written as a sentence; `problem` shows it in red. */
export type Finding = { text: string; problem?: boolean };
/** A headline figure; `problem` shows it in red. */
export type Figure = { label: string; value: string; problem?: boolean };

export type ReportLabels = {
  /** e.g. "Generated on" */
  generatedOn: string;
  /** e.g. "Page {n} of {m}" */
  page: string;
  about?: string;
  findings?: string;
  figures?: string;
  glossary?: string;
};

export type ReportFile = {
  title: string;
  business: string;
  /** Label and value pairs shown under the title, e.g. ["Period", "01/12/2026 – 07/12/2026"]. */
  meta: [string, string][];
  sections: Section[];
  /** "What this report shows": a few plain sentences. */
  about?: string;
  findings?: Finding[];
  figures?: Figure[];
  /** "How to read this report": term and meaning. */
  glossary?: [string, string][];
  /** What the file really holds, when that is not the period and property asked for: the download's name and record say this. */
  covers?: { from: string; to: string; place: { id: string | null; name: string } | null };
  /** Problems found; when absent, rows with a problem are counted. */
  problemCount?: number;
  /** Printed at the foot of every PDF page and after the CSV/Excel rows. */
  footnote?: string;
  generatedAt: Date;
  labels?: ReportLabels;
};

export const REPORT_FORMATS = ["csv", "xlsx", "pdf"] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/** `?format=` value: absent means CSV; anything not exactly one of the three is refused (null). */
export function parseFormat(value: string | null): ReportFormat | null {
  if (value === null) return "csv";
  return (REPORT_FORMATS as readonly string[]).includes(value) ? (value as ReportFormat) : null;
}

export const DEFAULT_LABELS: ReportLabels = {
  generatedOn: "Generated on",
  page: "Page {n} of {m}",
  about: "What this report shows",
  findings: "Key findings",
  figures: "Summary",
  glossary: "How to read this report",
};

/** A label with its English default. */
export function labelOf(r: ReportFile, key: "about" | "findings" | "figures" | "glossary"): string {
  return r.labels?.[key] ?? DEFAULT_LABELS[key]!;
}

/** Problems in the report: its own count, or the rows that carry a problem. */
export function problemCount(r: ReportFile): number {
  if (typeof r.problemCount === "number") return r.problemCount;
  return r.sections.reduce(
    (n, s) => n + (s.problems ?? []).filter((p) => p && p.length > 0).length,
    0,
  );
}

/** Whether cell (row i, column j) of a section is a problem. */
export function isProblem(s: Section, i: number | "total", j: number): boolean {
  if (i === "total") return s.totalProblems?.includes(j) ?? false;
  return s.problems?.[i]?.includes(j) ?? false;
}

/** Number of data rows across all sections (for the download log). */
export function rowCount(r: ReportFile): number {
  return r.sections.reduce((n, s) => n + s.rows.length, 0);
}

/** "10/12/2026 14:05" in Europe/London. */
export function londonStamp(d: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

const GBP = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const NUM = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

/** A cell as people read it (PDF): pence as £1,234.56, numbers with separators, percentages with %. */
export function displayCell(value: Cell, kind: ColumnKind = "text"): string {
  if (value === null || value === "") return "";
  if (typeof value === "number") {
    if (kind === "pence") return GBP.format(value / 100);
    if (kind === "percent") return `${NUM.format(value)}%`;
    return NUM.format(value);
  }
  return value;
}

/**
 * A section from a table whose first row is the header (the shape the CSV routes
 * already build). `kinds` marks columns by index, e.g. `{ 5: "number" }`.
 */
export function sectionFrom(
  table: Cell[][],
  kinds: Record<number, ColumnKind> = {},
  extra: { heading?: string; empty?: string; widths?: Record<number, number> } = {},
): Section {
  const [header = [], ...rows] = table;
  return {
    heading: extra.heading,
    empty: extra.empty,
    columns: header.map((label, i) => ({
      label: String(label ?? ""),
      kind: kinds[i],
      width: extra.widths?.[i],
    })),
    rows,
  };
}
