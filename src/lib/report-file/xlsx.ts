import ExcelJS from "exceljs";
import { isProblem, labelOf, type Cell, type ReportFile, type Section } from "./model";

const POUNDS = '"£"#,##0.00';
/** The app's danger red (#c42b23): problems only, everything else keeps the default colour. */
const RED = { argb: "FFC42B23" };

/** Excel's sheet-name rules: no \ / * ? : [ ], at most 31 characters, unique. */
function sheetName(raw: string, used: Set<string>): string {
  const base = (
    raw
      .replace(/[\\/*?:[\]]/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Report"
  ).slice(0, 31);
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) {
    const tag = ` (${n})`;
    name = base.slice(0, 31 - tag.length) + tag;
  }
  used.add(name.toLowerCase());
  return name;
}

/**
 * One worksheet per section; the first also carries the title and meta rows. Pence become
 * pounds with a £ number format; text is always stored as text, so nothing runs as a formula.
 */
export async function toXlsxBuffer(r: ReportFile): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Taventra Hub";
  wb.created = r.generatedAt;
  const used = new Set<string>();
  const sections = r.sections.length ? r.sections : [{ columns: [], rows: [] }];
  sections.forEach((s, i) => {
    const ws = wb.addWorksheet(sheetName(s.heading ?? r.title, used));
    if (i === 0) {
      ws.addRow([r.title]).font = { bold: true, size: 13 };
      ws.addRow([r.business]);
      for (const [k, v] of r.meta) ws.addRow([k, v]);
      ws.addRow([]);
      if (r.about) {
        ws.addRow([labelOf(r, "about")]).font = { bold: true };
        ws.addRow([r.about]);
        ws.addRow([]);
      }
      if (r.findings?.length) {
        ws.addRow([labelOf(r, "findings")]).font = { bold: true };
        for (const f of r.findings) {
          const row = ws.addRow([f.text]);
          if (f.problem) row.getCell(1).font = { color: RED, bold: true };
        }
        ws.addRow([]);
      }
      if (r.figures?.length) {
        ws.addRow([labelOf(r, "figures")]).font = { bold: true };
        for (const f of r.figures) {
          const row = ws.addRow([f.label, f.value]);
          if (f.problem) row.getCell(2).font = { color: RED, bold: true };
        }
        ws.addRow([]);
      }
    }
    if (s.heading) ws.addRow([s.heading]).font = { bold: true };
    const header = ws.addRow(s.columns.map((c) => c.label));
    header.font = { bold: true };
    const put = (row: Cell[], rowIndex: number | null) => {
      const added = ws.addRow(
        row.map((v, j) => {
          if (v === null) return null;
          if (typeof v === "number") return s.columns[j]?.kind === "pence" ? v / 100 : v;
          return v; // a plain string is stored as text, never as a formula
        }),
      );
      s.columns.forEach((c, j) => {
        const cell = added.getCell(j + 1);
        if (c.kind === "pence") cell.numFmt = POUNDS;
        if (isProblem(s as Section, rowIndex ?? "total", j))
          cell.font = { color: RED, bold: rowIndex === null };
      });
      return added;
    };
    s.rows.forEach((row, k) => put(row, k));
    if ("total" in s && s.total) {
      const t = put(s.total, null);
      t.eachCell((c, n) => {
        if (!isProblem(s as Section, "total", n - 1)) c.font = { bold: true };
      });
    }
    s.columns.forEach((c, j) => {
      const longest = Math.max(
        c.label.length,
        ...s.rows.slice(0, 500).map((row) => String(row[j] ?? "").length),
      );
      ws.getColumn(j + 1).width = Math.min(Math.max(longest + 2, 10), 50);
    });
    if (r.glossary?.length && i === sections.length - 1) {
      ws.addRow([]);
      ws.addRow([labelOf(r, "glossary")]).font = { bold: true };
      for (const [k, v] of r.glossary) ws.addRow([k, v]).getCell(1).font = { bold: true };
    }
    if (r.footnote && i === sections.length - 1) {
      ws.addRow([]);
      ws.addRow([r.footnote]).font = { italic: true };
    }
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
