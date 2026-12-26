import { deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { readAmountSheet, readSpreadsheet, SpreadsheetError } = await import("./spreadsheet");

type Entry = { name: string; data: Buffer; says?: number };
/** `big`: a zip64 file, as large exports write it: every size and place sits in an extra field. */
type Kind = { names?: string; big?: boolean; before?: string; saysCount?: number };
const MAX = 0xffffffff;
const int64 = (...n: number[]) => {
  const b = Buffer.alloc(8 * n.length);
  n.forEach((v, i) => b.writeBigUInt64LE(BigInt(v), 8 * i));
  return b;
};

/** A zip written by hand, so a file can lie about its sizes. */
function zip(entries: Entry[], { big, before = "", saysCount }: Kind = {}): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const packed = deflateRawSync(e.data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(big ? MAX : packed.length, 18);
    head.writeUInt32LE(big ? MAX : (e.says ?? e.data.length), 22);
    head.writeUInt16LE(name.length, 26);
    const size = e.says ?? e.data.length;
    const sizes = big ? int64(size, packed.length, at) : Buffer.alloc(0);
    const extra = big ? Buffer.concat([Buffer.from([1, 0, sizes.length, 0]), sizes]) : sizes;
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt32LE(big ? MAX : packed.length, 20);
    dir.writeUInt32LE(big ? MAX : size, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt16LE(extra.length, 30);
    dir.writeUInt32LE(big ? MAX : at, 42);
    parts.push(head, name, packed);
    central.push(dir, name, extra);
    at += 30 + name.length + packed.length;
  }
  const dirs = Buffer.concat(central);
  const count = saysCount ?? entries.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(big ? 0xffff : count, 8);
  end.writeUInt16LE(big ? 0xffff : count, 10);
  end.writeUInt32LE(big ? MAX : dirs.length, 12);
  end.writeUInt32LE(big ? MAX : at, 16);
  const bigEnd = Buffer.concat([
    Buffer.from("PK\x06\x06"),
    int64(44),
    Buffer.alloc(12),
    int64(count, count, dirs.length, at),
    Buffer.from("PK\x06\x07"),
    Buffer.alloc(4),
    int64(at + dirs.length),
    Buffer.from([1, 0, 0, 0]),
  ]);
  return Buffer.concat([Buffer.from(before), ...parts, dirs, ...(big ? [bigEnd] : []), end]);
}

const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** The least an .xlsx needs, with this sheet. */
const book = (sheet: string, extra: Entry[] = [], says?: number, kind: Kind = {}) =>
  zip(
    [
      {
        name: "xl/workbook.xml",
        data: Buffer.from(
          `<workbook ${main} xmlns:r="${rel}"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets>${kind.names ?? ""}</workbook>`,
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
    ],
    kind,
  );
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

  it("with plain numbers, 0.5 is an amount and not a time, and a formula without a result is not nothing", async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("A");
    sheet.addRow(["Lift", 0.5, -0.25, 1234.56]);
    sheet.addRow(["Sum", { formula: "SUM(B1:B1)", result: 0.5 }, { formula: "SUM(C1:C1)" }]);
    const file = new File([(await book.xlsx.writeBuffer()) as ArrayBuffer], "a.xlsx");
    expect((await readAmountSheet(file, 10)).rows).toEqual([
      ["Lift", "0.5", "-0.25", "1234.56"],
      ["Sum", "0.5", "=SUM(C1:C1)"],
    ]);
    expect((await readSpreadsheet(file, 10))[0][1]).toBe("12:00");
  });
  it("for amounts, a merged amount is there once, and hidden rows and columns are read", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("P&L");
    ws.addRow(["December 2026", null, null]);
    ws.mergeCells("A1:C1");
    ws.addRow(["Account", "Dec 2026", "Nov 2026"]);
    ws.addRow(["Sales", 500, 7]);
    ws.addRow(["Bar", null, 8]);
    ws.mergeCells("B3:B4");
    ws.addRow(["Hidden", 20, 9]).hidden = true;
    ws.getColumn(3).hidden = true;
    const f = file(await wb.xlsx.writeBuffer(), "a.xlsx");
    expect((await readAmountSheet(f, 10)).rows).toEqual([
      ["December 2026", "", ""],
      ["Account", "Dec 2026", "Nov 2026"],
      ["Sales", "500", "7"],
      ["Bar", "", "8"],
      ["Hidden", "20", "9"],
    ]);
  });
  it("for amounts, the first sheet that can be seen, and pence", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Old", { state: "hidden" }).addRow(["Old", 1]);
    wb.addWorksheet("Now").addRow(["Now", 1234.565, -0.005, 1e-14, 1.234, 0.1 + 0.2]);
    const f = file(await wb.xlsx.writeBuffer(), "a.xlsx");
    expect((await readAmountSheet(f, 10)).rows).toEqual([
      ["Now", "1234.57", "-0.01", "0", "1.23", "0.3"],
    ]);
    expect((await readSpreadsheet(f, 10))[0][0]).toBe("Old");
  });
  it("text files with semicolons or tabs only where amounts are read", async () => {
    const text = (body: string | Uint8Array, name: string) => new File([body as BlobPart], name);
    const semi = "Account;Dec 2026\nSales;1.234,50\n";
    const utf16 = Buffer.from("\ufeffAccount\tDec 2026\nSales\t£5\n", "utf16le");
    expect((await readAmountSheet(text(semi, "a.csv"), 10)).rows[1]).toEqual(["Sales", "1234.50"]);
    expect((await readSpreadsheet(text(semi, "a.csv"), 10))[1]).toEqual(["Sales;1.234", "50"]);
    for (const name of ["a.txt", "a.TSV"]) {
      expect((await readAmountSheet(text(utf16, name), 10)).rows[1]).toEqual(["Sales", "£5"]);
      expect(await codeOf(text(utf16, name))).toBe("type");
    }
    await expect(readAmountSheet(text("A;1,5\nB;1.5\n", "a.csv"), 10)).rejects.toMatchObject({
      code: "mixedDecimals",
      names: ["A", "B"],
    });
  });
  it("for amounts, a percentage is not money", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("P&L");
    ws.addRow(["Account", "Dec 2026", "Wages %"]);
    ws.addRow(["Wages", 300, 0.0125]).getCell(3).numFmt = "0.0%";
    ws.addRow(["Rent", 200, { formula: "B3/B9", result: -0.5 }]).getCell(3).numFmt = "0%;(0%)";
    ws.addRow(["Lift", 5, 0.5]).getCell(3).numFmt = '0.00" 100%"';
    const f = file(await wb.xlsx.writeBuffer(), "a.xlsx");
    expect((await readAmountSheet(f, 10)).rows.map((r) => r[2])).toEqual([
      "Wages %",
      "1.25%",
      "-50%",
      "0.5",
    ]);
  });
  it("says whether thousands of a comma file can be cut", async () => {
    const of = async (body: string, name = "a.csv") =>
      (await readAmountSheet(new File([body], name), 10)).unquoted;
    expect(await of("Account,Dec 2026\nSales,1,200\n")).toBe(true);
    expect(await of('Account,Dec 2026\nSales,"1,200"\n')).toBe(false);
    expect(await of("Account;Dec 2026\nSales;1.200,50\n")).toBe(false);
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
      `<!-- <row r="1"> --><row r="4000000000"/>`,
      `<!--><row r="1"/>--><row r="4000000000"/>`,
      `<row r="1"><c r="A1" t="inlineStr"><is><t><![CDATA[<!--]]></t></is></c></row><row r="4000000000"/><!-- -->`,
      `<row r="1"><c r="A1" t="inlineStr"><is><t><![CDATA[<row x="]]></t></is></c></row><row r="4000000000"/>`,
      `<?x <row x=" ?><row r="4000000000"/>`,
      `<row r="&#52;000000000"/>`,
      `<row\nr = '4000000000'/>`,
      `<!DOCTYPE x [<!ENTITY a "<!--">]><row r="4000000000"/>`,
    ])
      expect(await codeOf(file(book(sheet(hidden)))), hidden).toBe("unreadable");
  });

  it("finds a huge merged block behind a comment or CDATA", async () => {
    const huge = `<mergeCells><mergeCell ref="A1:XFD1048576"/></mergeCells>`;
    for (const after of [
      `<!-- <mergeCells x=" -->${huge}`,
      `<!-- a --><!-- ">' -->${huge}`,
      `<mergeCells><!-- --><mergeCell x="<!--" ref="$A$1:$XFD$1048576"/><!-- --></mergeCells>`,
      `<x><![CDATA[<!--]]></x>${huge}<!-- -->`,
    ])
      expect(await codeOf(file(book(sheet(row(1, "x"), after)))), after).not.toBe("read");
  });

  it("does not mind a huge block that is only written in a comment or in text", async () => {
    const text =
      row(1, "a") + `<row r="2"><c r="A2"><v><![CDATA[<row r="4000000000">]]></v></c></row>`;
    const comment = `<!-- <mergeCell ref="A1:XFD1048576"/> -->`;
    expect((await readSpreadsheet(file(book(sheet(text, comment))), 500))[0]).toEqual(["a"]);
  });

  it("reads one-cell merges and merges with dollar signs", async () => {
    const merges = `<mergeCells><mergeCell ref="A1"/><mergeCell ref="$A$2:$B$2"/></mergeCells>`;
    expect(
      await readSpreadsheet(file(book(sheet(row(1, "Email") + row(2, "a"), merges))), 500),
    ).toEqual([["Email"], ["a", "a"]]);
  });

  it("reads zip64 files, and files with something in front of the zip", async () => {
    const rows = sheet(row(1, "Email"));
    for (const kind of [{ big: true }, { before: "JUNKJUNK" }, { big: true, before: "JUNK" }])
      expect(await readSpreadsheet(file(book(rows, [], undefined, kind)), 500)).toEqual([
        ["Email"],
      ]);
  });

  it("keeps the same limits for them, whatever the file says", async () => {
    const huge = sheet(row(1, "a".repeat(30_000_000)));
    const many = Array.from({ length: 1200 }, (_, i) => ({
      name: `x/${i}`,
      data: Buffer.from("x"),
    }));
    for (const kind of [{ big: true }, { before: "JUNK" }, { big: true, before: "JUNK" }]) {
      expect(await codeOf(file(book(huge, [], undefined, kind)))).toBe("unpacked");
      expect(await codeOf(file(book(huge, [], 100, kind)))).toBe("unpacked");
      expect(
        await codeOf(file(book(sheet(row(1, "x")), many, undefined, { ...kind, saysCount: 3 }))),
      ).toBe("unpacked");
    }
    expect(await codeOf(file(book(sheet(row(1, "x")), [], 9_000_000_000, { big: true })))).toBe(
      "unpacked",
    );
  });

  it("never opens names given to whole sheets, however they are written", async () => {
    const name = '<definedName name="a">A!$A$1:$B$2</definedName>';
    // Small blocks, but far too many cells if they were read: 4 cells each, 200,000 times.
    const names = `<!-- </definedNames> --><definedNames x=">">${name.repeat(200_000)}</definedNames >`;
    const started = performance.now();
    expect(await codeOf(file(book(sheet(row(1, "x")), [], undefined, { names })))).toBe("read");
    expect(performance.now() - started).toBeLessThan(3000);
    const spy = vi.spyOn(ExcelJS.Workbook.prototype, "model", "set");
    await codeOf(file(book(sheet(row(1, "x")), [], undefined, { names })));
    const seen = spy.mock.calls[0][0] as unknown as { definedNames?: unknown[] };
    spy.mockRestore();
    expect(seen.definedNames ?? []).toEqual([]);
  });

  it("refuses many thousands of tiny merges, which take minutes to check against each other", async () => {
    const refs = Array.from({ length: 20_000 }, (_, i) => `<mergeCell ref="A${i + 2}"/>`);
    const f = file(book(sheet(row(1, "x"), `<mergeCells>${refs.join("")}</mergeCells>`)));
    expect(await codeOf(f)).toBe("unpacked");
  });

  it("counts merged cells over all sheets together", async () => {
    const block = sheet(row(1, "x"), `<mergeCells><mergeCell ref="A1:CV600"/></mergeCells>`);
    const more = [2, 3].map((n) => ({
      name: `xl/worksheets/sheet${n}.xml`,
      data: Buffer.from(block),
    }));
    expect(await codeOf(file(book(block)))).toBe("read");
    expect(await codeOf(file(book(block, more)))).toBe("unpacked");
  });

  it("makes no cells for the empty ones before a cell far to the right", async () => {
    const getCell = vi.spyOn(
      Object.getPrototypeOf(new ExcelJS.Workbook().addWorksheet().getRow(1)),
      "getCellEx",
    );
    const far = `<row r="1"><c r="A1"><v>1</v></c><c r="XFD1"><v>2</v></c><c r="C1" s="0"/></row>`;
    const [cells] = await readSpreadsheet(file(book(sheet(far))), 500);
    expect(getCell.mock.calls.length).toBeLessThan(10);
    getCell.mockRestore();
    expect([cells.length, cells[0], cells[1], cells[16383]]).toEqual([16384, "1", "", "2"]);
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
