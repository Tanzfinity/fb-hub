import type { Cell, ReportFile } from "./model";

/** RFC 4180 field; spreadsheet formulas are neutralised with a leading apostrophe. */
function field(cell: Cell): string {
  let s = cell === null ? "" : String(cell);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV text: the meta rows, a blank line, then each section (heading line if any, header
 * row, data rows) separated by blank lines. Money stays plain pounds (1234.56) so payroll
 * and spreadsheet imports keep working; the footnote goes last.
 */
export function toCsvText(r: ReportFile): string {
  const lines: Cell[][] = [...r.meta.map(([k, v]) => [k, v] as Cell[]), []];
  r.sections.forEach((s, i) => {
    if (i > 0) lines.push([]);
    if (s.heading) lines.push([s.heading]);
    lines.push(s.columns.map((c) => c.label));
    for (const row of s.rows) {
      lines.push(
        row.map((v, j) =>
          s.columns[j]?.kind === "pence" && typeof v === "number" ? (v / 100).toFixed(2) : v,
        ),
      );
    }
  });
  if (r.footnote) lines.push([], [r.footnote]);
  return lines.map((row) => row.map(field).join(",")).join("\r\n");
}
