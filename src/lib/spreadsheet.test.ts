import { deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { readSpreadsheet, SpreadsheetError } = await import("./spreadsheet");

type Entry = { name: string; data: Buffer; says?: number };

/** A zip written by hand, so a file can lie about its sizes. */
function zip(entries: Entry[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const packed = deflateRawSync(e.data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(e.says ?? e.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt32LE(packed.length, 20);
    dir.writeUInt32LE(e.says ?? e.data.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(at, 42);
    parts.push(head, name, packed);
    central.push(dir, name);
    at += 30 + name.length + packed.length;
  }
  const dirs = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dirs.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dirs, end]);
}

const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** The least an .xlsx needs, with this sheet. */
const book = (sheet: string, extra: Entry[] = [], says?: number) =>
  zip([
    {
      name: "xl/workbook.xml",
      data: Buffer.from(
        `<workbook ${main} xmlns:r="${rel}"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: Buffer.from(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
    },
    { name: "xl/worksheets/sheet1.xml", data: Buffer.from(sheet), says },
    ...extra,
  ]);
const sheet = (rows: string, after = "") =>
  `<worksheet ${main}><sheetData>${rows}</sheetData>${after}</worksheet>`;
const row = (n: number | string, text: string) =>
  `<row r="${n}"><c r="A${n}" t="inlineStr"><is><t>${text}</t></is></c></row>`;

const file = (data: Buffer | ExcelJS.Buffer, name = "staff.xlsx") =>
  new File([new Uint8Array(data as ArrayBuffer)], name);
const codeOf = async (f: File) =>
  readSpreadsheet(f, 500).then(
    () => "read",
    (e) => (e instanceof SpreadsheetError ? e.code : `other: ${e}`),
  );

describe("readSpreadsheet", () => {
  it("reads a real workbook: dates, times, numbers, formulas, links, merged cells, styles", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Staff");
    ws.columns = [{ width: 30 }, { width: 12 }];
    ws.addRow(["Name", "Start", "In", "Hours", "Email", "Note"]);
    ws.addRow([
      "Zoë",
      new Date(Date.UTC(2026, 11, 25)),
      new Date(Date.UTC(1899, 11, 30, 9, 30)),
      { formula: "4+4", result: 8 },
      { text: "zoe@example.test", hyperlink: "mailto:zoe@example.test" },
      { richText: [{ text: "Part " }, { font: { bold: true }, text: "time" }] },
    ]);
    ws.getCell("B2").numFmt = "dd/mm/yyyy";
    ws.getCell("C2").numFmt = "hh:mm";
    ws.addRow(["Kitchen"]);
    ws.mergeCells("A3:A4");
    ws.getCell("B4").value = "x";
    ws.getCell("A2").dataValidation = { type: "list", formulae: ['"a,b"'] };
    wb.addWorksheet("Other").addRow(["no"]);
    const rows = await readSpreadsheet(file(await wb.xlsx.writeBuffer()), 500);
    expect(rows[0]).toEqual(["Name", "Start", "In", "Hours", "Email", "Note"]);
    expect(rows[1]).toEqual(["Zoë", "25/12/2026", "09:30", "8", "zoe@example.test", "Part time"]);
    expect(rows[2][0]).toBe("Kitchen");
    expect(rows[3].slice(0, 2)).toEqual(["Kitchen", "x"]);
  });

  it("reads a small hand-made workbook", async () => {
    expect(await readSpreadsheet(file(book(sheet(row(1, "Email")))), 500)).toEqual([["Email"]]);
  });

  it("refuses a small file that unpacks to more than 20 MB", async () => {
    const f = file(book(sheet(row(1, "a".repeat(30_000_000)))));
    expect(f.size).toBeLessThan(1024 * 1024);
    expect(await codeOf(f)).toBe("unpacked");
  });

  it("does not believe a file that says it is small", async () => {
    expect(await codeOf(file(book(sheet(row(1, "a".repeat(30_000_000))), [], 100)))).toBe(
      "unpacked",
    );
  });

  it("counts the parts together, not one by one", async () => {
    const part = (n: number) => ({
      name: `xl/worksheets/sheet${n}.xml`,
      data: Buffer.from(sheet(row(1, "a".repeat(8_000_000)))),
    });
    expect(await codeOf(file(book(sheet(row(1, "x")), [part(2), part(3), part(4)])))).toBe(
      "unpacked",
    );
  });

  it("refuses thousands of entries", async () => {
    const many = Array.from({ length: 1200 }, (_, i) => ({
      name: `x/${i}`,
      data: Buffer.from("x"),
    }));
    expect(await codeOf(file(book(sheet(row(1, "x")), many)))).toBe("unpacked");
  });

  it("refuses a tiny file that asks for billions of merged cells, or a row in the billions", async () => {
    const merge = (r: string) => `<mergeCells count="1"><mergeCell ref="${r}"/></mergeCells>`;
    expect(await codeOf(file(book(sheet(row(1, "x"), merge("A1:XFD1048576")))))).toBe("unpacked");
    expect(await codeOf(file(book(sheet(row(1, "x"), merge("&#65;1:XFD1048576")))))).toBe(
      "unreadable",
    );
    expect(await codeOf(file(book(sheet(row(4000000000, "x")))))).toBe("unreadable");
    // The same row, hidden from a simple search.
    for (const hidden of [
      `<row x=">" r="4000000000"/>`,
      `<row x=" r='1'" r="4000000000"/>`,
      `<!-- <row x=" --><row r="4000000000"/>`,
      `<?x <row x=" ?><row r="4000000000"/>`,
    ])
      expect(await codeOf(file(book(sheet(hidden)))), hidden).toBe("unreadable");
  });

  it("ignores rules that cover whole sheets", async () => {
    const rules = `<dataValidations count="1"><dataValidation type="whole" sqref="A1:XFD1048576"><formula1>1</formula1></dataValidation></dataValidations>`;
    expect(await codeOf(file(book(sheet(row(1, "x"), rules))))).toBe("read");
  });

  it("refuses a file that is not a workbook, and other types", async () => {
    expect(await codeOf(file(Buffer.from("hello")))).toBe("unreadable");
    expect(await codeOf(file(Buffer.from("hello"), "a.pdf"))).toBe("type");
    expect(await codeOf(file(Buffer.alloc(1024 * 1024 + 1)))).toBe("tooBig");
  });
});
