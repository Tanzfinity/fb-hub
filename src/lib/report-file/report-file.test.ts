import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { toCsvText } from "./csv";
import { pdfSafe } from "./pdf";
import { parseFormat, problemCount, type ReportFile } from "./model";
import { toPdfBytes } from "./pdf";
import { reportResponse } from "./response";
import { toXlsxBuffer } from "./xlsx";

const at = new Date("2026-12-10T14:05:00Z");

function sample(rows = 2): ReportFile {
  return {
    title: "Payroll",
    business: "Oakmere",
    meta: [["Period", "01/12/2026 – 07/12/2026"]],
    sections: [
      {
        heading: "People",
        columns: [
          { label: "Name" },
          { label: "Hours", kind: "number" },
          { label: "Pay", kind: "pence" },
        ],
        rows: Array.from({ length: rows }, (_, i) => [
          i === 0 ? "=SUM(A1)" : `Person ${i}`,
          i,
          123456,
        ]),
      },
    ],
    footnote: "Calculated by Taventra; check with your payroll provider.",
    generatedAt: at,
  };
}

describe("parseFormat", () => {
  it("accepts the three formats and defaults to CSV", () => {
    expect(parseFormat("csv")).toBe("csv");
    expect(parseFormat("xlsx")).toBe("xlsx");
    expect(parseFormat("pdf")).toBe("pdf");
    expect(parseFormat(null)).toBe("csv");
  });
  it("refuses anything else", () => {
    expect(parseFormat("PDF")).toBeNull();
    expect(parseFormat("exe")).toBeNull();
    expect(parseFormat("pdf\u0000")).toBeNull();
    expect(parseFormat("")).toBeNull();
  });
});

describe("toCsvText", () => {
  it("writes meta, then each section with heading and header, pence as plain pounds, formulas as text", () => {
    const lines = toCsvText(sample()).split("\r\n");
    expect(lines[0]).toBe("Period,01/12/2026 – 07/12/2026");
    expect(lines[1]).toBe("");
    expect(lines[2]).toBe("People");
    expect(lines[3]).toBe("Name,Hours,Pay");
    expect(lines[4]).toBe("'=SUM(A1),0,1234.56");
  });
  it("leaves a section with no heading without a heading line", () => {
    const r = sample();
    r.sections[0].heading = undefined;
    expect(toCsvText(r).split("\r\n")[2]).toBe("Name,Hours,Pay");
  });
});

describe("toXlsxBuffer", () => {
  it("stores pence as pounds with a £ format and formula-looking text as a string", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await toXlsxBuffer(sample())) as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    const cells: ExcelJS.Cell[] = [];
    ws.eachRow((row) => row.eachCell((c) => cells.push(c)));
    const pay = cells.find((c) => c.value === 1234.56);
    expect(pay?.numFmt).toContain("£");
    const f = cells.find((c) => String(c.value).includes("SUM"));
    expect(f?.type).toBe(ExcelJS.ValueType.String);
    expect(cells.some((c) => c.value === "Period")).toBe(true);
  });
  it("gives each section a unique sheet name of at most 31 characters", async () => {
    const r = sample();
    const long = "A very long section heading that goes on and on";
    r.sections = [
      { ...r.sections[0], heading: long },
      { ...r.sections[0], heading: long },
      { ...r.sections[0], heading: "Bad/chars*?" },
    ];
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await toXlsxBuffer(r)) as unknown as ArrayBuffer);
    const names = wb.worksheets.map((w) => w.name);
    expect(new Set(names).size).toBe(3);
    expect(names.every((n) => n.length <= 31 && !/[\\/*?:[\]]/.test(n))).toBe(true);
  });
});

describe("pdfSafe", () => {
  it("keeps £ and en dash, folds accents, replaces what Helvetica cannot draw", () => {
    expect(pdfSafe("£12 – Zoë")).toBe("£12 – Zoë");
    expect(pdfSafe("Łukasz ő")).toBe("Lukasz o");
    expect(pdfSafe("😀 ≥ 漢")).toBe("? ? ?");
  });
});

describe("toPdfBytes", () => {
  it("draws a minus as one, so that an amount below £0 is never a question", () => {
    expect(pdfSafe("\u2212£400")).toBe("-£400");
  });

  it("makes a PDF", async () => {
    const bytes = await toPdfBytes(sample());
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("%PDF");
  });
  it("paginates 6,000 rows quickly", async () => {
    const t0 = Date.now();
    const doc = await PDFDocument.load(await toPdfBytes(sample(6000)));
    expect(doc.getPageCount()).toBeGreaterThan(50);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
  it("copes with characters Helvetica cannot draw and very long cells", async () => {
    const r = sample();
    r.sections[0].rows.push(["Łukasz 😀 ≥ " + "x".repeat(300), 1, null]);
    r.business = "Café 漢";
    await expect(toPdfBytes(r)).resolves.toBeInstanceOf(Uint8Array);
  });
  it("handles an empty section", async () => {
    const r = sample(0);
    await expect(toPdfBytes(r)).resolves.toBeInstanceOf(Uint8Array);
  });
});

describe("reportResponse", () => {
  it("sets the type and attachment name for each format", async () => {
    const r = sample();
    const csv = await reportResponse(r, "csv", "payroll-2026-12-01");
    expect(csv.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(csv.headers.get("Content-Disposition")).toBe(
      'attachment; filename="payroll-2026-12-01.csv"',
    );
    expect([...new Uint8Array(await csv.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const xlsx = await reportResponse(r, "xlsx", "payroll");
    expect(xlsx.headers.get("Content-Type")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(xlsx.headers.get("Content-Disposition")).toContain('filename="payroll.xlsx"');
    const pdf = await reportResponse(r, "pdf", "payroll");
    expect(pdf.headers.get("Content-Type")).toBe("application/pdf");
    expect(pdf.headers.get("Cache-Control")).toBe("private, no-store");
  });
});

describe("sectionFrom", () => {
  it("takes the first row as the header and marks column kinds", async () => {
    const { sectionFrom } = await import("./model");
    const s = sectionFrom(
      [
        ["Name", "Hours"],
        ["A", 1],
      ],
      { 1: "number" },
      { heading: "People", widths: { 0: 3 } },
    );
    expect(s.columns).toEqual([
      { label: "Name", kind: undefined, width: 3 },
      { label: "Hours", kind: "number", width: undefined },
    ]);
    expect(s.rows).toEqual([["A", 1]]);
    expect(s.heading).toBe("People");
  });
});

describe("toPdfBytes layout", () => {
  it("fits money in a 22-column payroll table without cutting it", async () => {
    const { pdfColumnLayout } = await import("./pdf");
    const { PDFDocument: Doc, StandardFonts } = await import("pdf-lib");
    const doc = await Doc.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const columns = Array.from({ length: 22 }, (_, i) => ({
      label: i === 1 ? "Name" : `Column heading ${i}`,
      kind: i < 2 ? ("text" as const) : ("pence" as const),
    }));
    const rows = [Array.from({ length: 22 }, (_, i) => (i < 2 ? "Amelia Roberts" : 207812))];
    const layout = pdfColumnLayout({ columns, rows }, font, bold, 769.89);
    const total = layout.widths.reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(769.9);
    for (let i = 2; i < 22; i++) {
      expect(font.widthOfTextAtSize("£2,078.12", layout.size) + 6).toBeLessThanOrEqual(
        layout.widths[i] + 0.01,
      );
    }
    expect(layout.headerLines.flat().some((l) => l.includes("…"))).toBe(false);
  });

  it("makes room for the total, which is longer than any figure above it", async () => {
    const { pdfColumnLayout } = await import("./pdf");
    const { PDFDocument: Doc, StandardFonts } = await import("pdf-lib");
    const doc = await Doc.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const columns = [{ label: "Name" }, { label: "Pay", kind: "pence" as const }];
    const layout = pdfColumnLayout(
      { columns, rows: [["Ana", 900]], total: ["Total", 1234567890] },
      font,
      bold,
      523.28,
    );
    expect(bold.widthOfTextAtSize("£12,345,678.90", layout.size) + 6).toBeLessThanOrEqual(
      layout.widths[1] + 0.01,
    );
  });

  it("never cuts a heading in a very wide table", async () => {
    const { pdfColumnLayout } = await import("./pdf");
    const { PDFDocument: Doc, StandardFonts } = await import("pdf-lib");
    const doc = await Doc.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const columns = Array.from({ length: 22 }, (_, i) => ({
      label: i === 20 ? "sulphur dioxide and sulphites" : `Col ${i}`,
    }));
    const rows = [Array.from({ length: 22 }, () => "Contains (rye, wheat, barley)")];
    const layout = pdfColumnLayout({ columns, rows }, font, bold, 769.89);
    expect(layout.headerLines[20].join(" ")).toBe("sulphur dioxide and sulphites");
  });

  it("keeps a short heading whole above a narrow number column", async () => {
    const { pdfColumnLayout } = await import("./pdf");
    const { PDFDocument: Doc, StandardFonts } = await import("pdf-lib");
    const doc = await Doc.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const columns = [
      { label: "Date" },
      { label: "Due", kind: "number" as const },
      { label: "Completed", kind: "number" as const },
    ];
    const layout = pdfColumnLayout({ columns, rows: [["01/12/2026", 14, 13]] }, font, bold, 523.28);
    expect(layout.headerLines[1]).toEqual(["Due"]);
    expect(layout.headerLines[2]).toEqual(["Completed"]);
  });
});

describe("PDF cell wrapping", () => {
  it("wraps long cell text over several lines without cutting any of it", async () => {
    const { cellLines } = await import("./pdf");
    const { PDFDocument: Doc, StandardFonts } = await import("pdf-lib");
    const doc = await Doc.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const text = "Contains (rye, wheat, barley, oats) and sulphur dioxide";
    const lines = cellLines(text, font, 6, 40);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(" ")).toBe(text);
    expect(lines.every((l) => font.widthOfTextAtSize(l, 6) <= 40.01)).toBe(true);
    expect(lines.some((l) => l.includes("…"))).toBe(false);
  });

  it("breaks a single word wider than the column", async () => {
    const { cellLines } = await import("./pdf");
    const { PDFDocument: Doc, StandardFonts } = await import("pdf-lib");
    const doc = await Doc.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const lines = cellLines("Supercalifragilistic", font, 8, 20);
    expect(lines.join("")).toBe("Supercalifragilistic");
    expect(lines.every((l) => font.widthOfTextAtSize(l, 8) <= 20.01)).toBe(true);
  });
});

function explained(): ReportFile {
  return {
    title: "Timesheets report",
    business: "Oakmere",
    meta: [["Period", "Monday 01/12/2026 to Sunday 07/12/2026"]],
    about: "Every published shift compared with what each person clocked.",
    findings: [
      { text: "126 shifts were worked." },
      { text: "2 problems found: 1 late clock-in, 1 missed clock-in.", problem: true },
    ],
    figures: [
      { label: "Shifts worked", value: "126" },
      { label: "Late clock-ins", value: "1", problem: true },
    ],
    sections: [
      {
        heading: "Shifts and clock times",
        columns: [{ label: "Person" }, { label: "Clocked in" }, { label: "Problem" }],
        rows: [
          ["Liam", "17:14", "Late 14 min"],
          ["Grace", "11:00", ""],
        ],
        problems: [[1, 2], undefined],
        total: ["Total (2 shifts)", null, "1 problem"],
        totalProblems: [2],
      },
    ],
    glossary: [["Late clock-in", "More than 5 minutes after the shift's start."]],
    generatedAt: at,
  };
}

describe("explained reports", () => {
  it("CSV carries what it shows, key findings, the total row and how to read it", () => {
    const csv = toCsvText(explained());
    expect(csv).toContain("Every published shift compared with what each person clocked.");
    expect(csv).toContain("2 problems found: 1 late clock-in, 1 missed clock-in.");
    expect(csv).toContain("Shifts worked,126");
    expect(csv).toContain("Total (2 shifts),,1 problem");
    expect(csv).toContain("Late clock-in,More than 5 minutes after the shift's start.");
    expect(csv).toContain("Liam,17:14,Late 14 min");
  });

  it("Excel colours problem cells and problem findings red, and nothing else", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await toXlsxBuffer(explained())) as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    const red: string[] = [];
    const plain: string[] = [];
    ws.eachRow((row) =>
      row.eachCell((c) => {
        const argb = (c.font?.color as { argb?: string } | undefined)?.argb;
        (argb === "FFC42B23" ? red : plain).push(String(c.value));
      }),
    );
    expect(red).toEqual(
      expect.arrayContaining([
        "17:14",
        "Late 14 min",
        "2 problems found: 1 late clock-in, 1 missed clock-in.",
        "1 problem",
      ]),
    );
    expect(red).not.toContain("Total (2 shifts)");
    expect(red).not.toContain("Liam");
    expect(red).not.toContain("11:00");
    expect(plain).toContain("Liam");
  });

  it("PDF builds with explanations, red cells, totals and glossary", async () => {
    const bytes = await toPdfBytes(explained());
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it("problemCount uses the report's own count, else counts rows with a problem", () => {
    expect(problemCount(explained())).toBe(1);
    expect(problemCount({ ...explained(), problemCount: 7 })).toBe(7);
  });
});
