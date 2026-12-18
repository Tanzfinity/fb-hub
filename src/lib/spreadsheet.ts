import "server-only";

import ExcelJS from "exceljs";

import { parseCsv } from "./spreadsheet-parse";

/** Largest spreadsheet accepted for an import. */
export const SPREADSHEET_MAX_BYTES = 1024 * 1024;

export class SpreadsheetError extends Error {
  constructor(public code: "tooBig" | "type" | "unreadable") {
    super(code);
  }
}

/** Text of a spreadsheet cell: dates as DD/MM/YYYY, times as HH:MM. */
function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) {
    // Round to the nearest minute: Excel's floating-point times can come back as 09:29:59.999.
    const iso = new Date(Math.round(v.getTime() / 60_000) * 60_000).toISOString();
    // Excel keeps times of day as dates on 30/12/1899.
    if (v.getUTCFullYear() < 1901) return iso.slice(11, 16);
    if (iso.slice(11, 16) !== "00:00")
      return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}`;
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  }
  if (typeof v === "number") {
    if (v > 0 && v < 1) {
      const mins = Math.round(v * 24 * 60);
      return `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
    }
    return String(v);
  }
  if (typeof v === "object") {
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
  }
  return String(v);
}

/**
 * Reads a CSV file or the first sheet of an .xlsx into rows of text. Stops
 * reading a little past maxRows (header plus one more) so the caller can say
 * the file is too long without holding all of it.
 */
export async function readSpreadsheet(file: File, maxRows: number): Promise<string[][]> {
  if (file.size === 0 || file.size > SPREADSHEET_MAX_BYTES) throw new SpreadsheetError("tooBig");
  const name = file.name.toLowerCase();
  try {
    if (name.endsWith(".xlsx")) {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(await file.arrayBuffer());
      const sheet = book.worksheets[0];
      const rows: string[][] = [];
      sheet?.eachRow({ includeEmpty: false }, (row) => {
        if (rows.length > maxRows + 1) return;
        const cells: string[] = [];
        row.eachCell({ includeEmpty: true }, (cell, col) => {
          cells[col - 1] = cellText(cell.value);
        });
        rows.push(Array.from(cells, (c) => c ?? ""));
      });
      return rows;
    }
    if (name.endsWith(".csv")) return parseCsv(await file.text());
  } catch {
    throw new SpreadsheetError("unreadable");
  }
  throw new SpreadsheetError("type");
}
