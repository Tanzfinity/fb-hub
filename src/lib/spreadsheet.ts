import "server-only";

import ExcelJS from "exceljs";

import { parseCsv } from "./spreadsheet-parse";
import { safeWorkbook, UNPACKED_MAX_BYTES, WorkbookTooLarge } from "./workbook-zip";

/** Largest spreadsheet accepted for an import. */
export const SPREADSHEET_MAX_BYTES = 1024 * 1024;

/** Sheet settings that say nothing about the cells; some can name billions of cells in a few bytes. */
const NOT_READ = [
  "cols",
  "hyperlinks",
  "dataValidations",
  "conditionalFormatting",
  "autoFilter",
  "drawing",
  "picture",
  "tableParts",
  "extLst",
];

export class SpreadsheetError extends Error {
  constructor(public code: "tooBig" | "unpacked" | "type" | "unreadable") {
    super(code);
  }
}

/**
 * Text of a spreadsheet cell: dates as DD/MM/YYYY, times as HH:MM. `plain`: a number is never a time, and a formula
 * saved without its result gives the formula, so an amount that is not there does not look empty.
 */
function cellText(v: ExcelJS.CellValue, plain: boolean): string {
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
    if (!plain && v > 0 && v < 1) {
      const mins = Math.round(v * 24 * 60);
      return `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
    }
    return String(v);
  }
  if (typeof v === "object") {
    if (plain && ("formula" in v || "sharedFormula" in v) && v.result == null)
      return `=${"formula" in v ? v.formula : v.sharedFormula}`;
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue, plain);
    if ("text" in v) return String(v.text);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
  }
  return String(v);
}

/**
 * Reads a CSV file or the first sheet of an .xlsx into rows of text. Stops
 * reading a little past maxRows (header plus one more) so the caller can say
 * the file is too long without holding all of it. An .xlsx is checked and unpacked under a limit
 * first (workbook-zip.ts). `plainNumbers`: for files of amounts.
 */
export async function readSpreadsheet(
  file: File,
  maxRows: number,
  { plainNumbers = false } = {},
): Promise<string[][]> {
  if (file.size === 0 || file.size > SPREADSHEET_MAX_BYTES) throw new SpreadsheetError("tooBig");
  const name = file.name.toLowerCase();
  try {
    if (name.endsWith(".xlsx")) {
      const book = new ExcelJS.Workbook();
      const safe = safeWorkbook(Buffer.from(await file.arrayBuffer()));
      await book.xlsx.load(safe as unknown as ExcelJS.Buffer, { ignoreNodes: NOT_READ });
      const sheet = book.worksheets[0];
      const rows: string[][] = [];
      // One long text can be shared by thousands of cells.
      let length = 0;
      sheet?.eachRow({ includeEmpty: false }, (row) => {
        if (rows.length > maxRows + 1) return;
        const cells: string[] = [];
        // Only cells with something in them: asking for the empty ones too would create them, up
        // to 16,384 in each row. The rest stay "", as many as the row has.
        cells.length = row.cellCount;
        length += row.cellCount;
        row.eachCell({ includeEmpty: false }, (cell, col) => {
          const text = cellText(cell.value, plainNumbers);
          length += text.length;
          if (length > UNPACKED_MAX_BYTES) throw new WorkbookTooLarge();
          cells[col - 1] = text;
        });
        rows.push(Array.from(cells, (c) => c ?? ""));
      });
      return rows;
    }
    if (name.endsWith(".csv")) return parseCsv(await file.text());
  } catch (e) {
    throw new SpreadsheetError(e instanceof WorkbookTooLarge ? "unpacked" : "unreadable");
  }
  throw new SpreadsheetError("type");
}
