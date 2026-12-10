import ExcelJS from "exceljs";
import type { ReportFile } from "./model";

const POUNDS = '"£"#,##0.00';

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
    }
    if (s.heading) ws.addRow([s.heading]).font = { bold: true };
    const header = ws.addRow(s.columns.map((c) => c.label));
    header.font = { bold: true };
    for (const row of s.rows) {
      const added = ws.addRow(
        row.map((v, j) => {
          if (v === null) return null;
          if (typeof v === "number") return s.columns[j]?.kind === "pence" ? v / 100 : v;
          return v; // a plain string is stored as text, never as a formula
        }),
      );
      s.columns.forEach((c, j) => {
        if (c.kind === "pence") added.getCell(j + 1).numFmt = POUNDS;
      });
    }
    s.columns.forEach((c, j) => {
      const longest = Math.max(
        c.label.length,
        ...s.rows.slice(0, 500).map((row) => String(row[j] ?? "").length),
      );
      ws.getColumn(j + 1).width = Math.min(Math.max(longest + 2, 10), 50);
    });
    if (r.footnote && i === sections.length - 1) {
      ws.addRow([]);
      ws.addRow([r.footnote]).font = { italic: true };
    }
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
