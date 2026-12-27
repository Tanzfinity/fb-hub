import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import {
  DEFAULT_LABELS,
  displayCell,
  isProblem,
  labelOf,
  londonStamp,
  type Cell,
  type ReportFile,
  type Section,
} from "./model";

/** Characters in Windows-1252 above 0x7E that are not Latin-1 (all Helvetica can draw). */
const CP1252_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
/** Letters that do not decompose under NFD, and the minus of the screens (U+2212). */
const FOLD: Record<string, string> = {
  Ł: "L",
  ł: "l",
  Đ: "D",
  đ: "d",
  ı: "i",
  Ħ: "H",
  ħ: "h",
  "\u2212": "-",
};

function drawable(ch: string): boolean {
  const c = ch.codePointAt(0)!;
  return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || CP1252_EXTRA.has(ch);
}

/**
 * Text Helvetica (WinAnsi) can draw: accents are folded to the base letter, white space
 * becomes a space, a minus sign a hyphen, anything else (emoji, non-Latin scripts) becomes "?".
 */
export function pdfSafe(text: string): string {
  let out = "";
  for (const ch of text) {
    if (drawable(ch)) out += ch;
    else if (/\s/.test(ch)) out += " ";
    else if (FOLD[ch]) out += FOLD[ch];
    else {
      const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
      out += base && base !== ch && [...base].every(drawable) ? base : "?";
    }
  }
  return out;
}

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 36;
const SIZES = [8, 7, 6.5, 6];
const PAD = 6;
/** Tolerance for float error when a column is exactly as wide as its text. */
const EPS = 0.01;
const TEXT_CAP = 160;
const GREY = rgb(0.94, 0.95, 0.96);
const INK = rgb(0.08, 0.15, 0.24);
const MUTED = rgb(0.35, 0.4, 0.46);
const RULE = rgb(0.85, 0.87, 0.9);
/** The app's danger red (#c42b23), for problems only. */
const RED = rgb(0.769, 0.169, 0.137);

/** Cut text with "…" so it fits the width. */
function fit(text: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width + EPS) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (font.widthOfTextAtSize(text.slice(0, mid) + "…", size) <= width + EPS) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + "…" : "";
}

type Layout = { size: number; headSize: number; widths: number[]; headerLines: string[][] };

/** Lines of a header label within a width: at most two, the second cut with "…". */
/**
 * A body cell's text over as many lines as it needs: words are kept whole where they fit,
 * a word wider than the column is broken by characters. Nothing is cut, so a report never
 * hides part of a value (an allergen chart must show every cereal and nut it names).
 */
export function cellLines(text: string, font: PDFFont, size: number, width: number): string[] {
  const fits = (t: string) => font.widthOfTextAtSize(t, size) <= width + EPS;
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ").filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    let rest = word;
    while (!fits(rest)) {
      let n = 1;
      while (n < rest.length && fits(rest.slice(0, n + 1))) n++;
      lines.push(rest.slice(0, n));
      rest = rest.slice(n);
    }
    line = rest;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/**
 * Column widths sized from the content (first 300 rows and the total) and the longest word of each
 * header, stepping the font down from 8 pt to 6 pt for wide tables so figures are not cut.
 * Spare width goes to text columns by their relative width; text that still does not fit
 * wraps onto more lines (cellLines), so no value or heading is ever cut.
 */
export function pdfColumnLayout(
  s: Pick<Section, "columns" | "rows" | "total">,
  font: PDFFont,
  bold: PDFFont,
  usable: number,
): Layout {
  const sample = s.rows.slice(0, 300);
  const isText = s.columns.map((c) => !c.kind || c.kind === "text");
  let size = SIZES[0];
  let need: number[] = [];
  let headMin: number[] = [];
  for (const candidate of SIZES) {
    size = candidate;
    const head = size - 0.5;
    headMin = s.columns.map(
      (c) =>
        Math.max(
          0,
          ...pdfSafe(c.label)
            .split(" ")
            .map((w) => bold.widthOfTextAtSize(w, head)),
        ) + PAD,
    );
    need = s.columns.map((c, j) => {
      const content =
        Math.max(
          0,
          ...sample.map((row) =>
            font.widthOfTextAtSize(pdfSafe(displayCell(row[j] ?? null, c.kind)), size),
          ),
          // The total is in bold, and usually the longest figure in its column.
          s.total
            ? bold.widthOfTextAtSize(pdfSafe(displayCell(s.total[j] ?? null, c.kind)), size)
            : 0,
        ) + PAD;
      return Math.max(isText[j] ? Math.min(content, TEXT_CAP) : content, headMin[j]);
    });
    if (need.reduce((a, b) => a + b, 0) <= usable) break;
  }
  let widths = [...need];
  const total = widths.reduce((a, b) => a + b, 0);
  if (total <= usable) {
    const flex = s.columns.map((c, j) => (isText[j] ? (c.width ?? 1) : 0));
    const shares = flex.some((f) => f > 0) ? flex : s.columns.map((c) => c.width ?? 1);
    const sum = shares.reduce((a, b) => a + b, 0) || 1;
    widths = widths.map((w, j) => w + ((usable - total) * shares[j]) / sum);
  } else {
    // Too wide even at 6 pt: shrink text columns first (not below 40 pt), then everything.
    const over = total - usable;
    const room = widths.map((w, j) => (isText[j] ? Math.max(0, w - 40) : 0));
    const roomSum = room.reduce((a, b) => a + b, 0);
    const cut = Math.min(over, roomSum);
    widths = widths.map((w, j) => (roomSum ? w - (cut * room[j]) / roomSum : w));
    const now = widths.reduce((a, b) => a + b, 0);
    if (now > usable) widths = widths.map((w) => (w * usable) / now);
  }
  const headSize = size - 0.5;
  return {
    size,
    headSize,
    widths,
    headerLines: s.columns.map((c, j) =>
      cellLines(pdfSafe(c.label), bold, headSize, widths[j] - PAD),
    ),
  };
}

/**
 * A4 PDF with built-in Helvetica: business, title, meta and "generated on" at the top;
 * each section's table continues over pages with its header row repeated; footnote and
 * "Page n of m" at the foot of every page. Landscape when a table has more than 7 columns.
 */
export async function toPdfBytes(r: ReportFile): Promise<Uint8Array> {
  const labels = r.labels ?? DEFAULT_LABELS;
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`${r.title} – ${r.business}`));
  doc.setProducer("Taventra Hub");
  doc.setCreationDate(r.generatedAt);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const wide = r.sections.some((s) => s.columns.length > 7);
  const size: [number, number] = wide ? [A4[1], A4[0]] : A4;
  const usable = size[0] - MARGIN * 2;
  const bottom = MARGIN + 24;

  let page: PDFPage = doc.addPage(size);
  let y = size[1] - MARGIN;
  const text = (s: string, x: number, f: PDFFont, sz: number, color = INK) =>
    page.drawText(pdfSafe(s), { x, y, size: sz, font: f, color });

  // First-page heading
  text(r.business, MARGIN, font, 9, MUTED);
  y -= 18;
  text(r.title, MARGIN, bold, 15);
  y -= 16;
  for (const [k, v] of r.meta) {
    text(`${k}: ${v}`, MARGIN, font, 9, MUTED);
    y -= 12;
  }
  text(`${labels.generatedOn} ${londonStamp(r.generatedAt)}`, MARGIN, font, 9, MUTED);
  y -= 20;

  const newPage = () => {
    page = doc.addPage(size);
    y = size[1] - MARGIN;
    text(`${r.business} · ${r.title}`, MARGIN, font, 8, MUTED);
    y -= 18;
  };

  /** A wrapped paragraph; continues on a new page when needed. */
  const paragraph = (s: string, f: PDFFont, sz: number, color = INK, indent = 0) => {
    for (const line of cellLines(pdfSafe(s), f, sz, usable - indent)) {
      if (y - sz < bottom) newPage();
      text(line, MARGIN + indent, f, sz, color);
      y -= sz + 3;
    }
  };
  const heading = (s: string) => {
    if (y - 30 < bottom) newPage();
    text(s, MARGIN, bold, 10.5);
    y -= 14;
  };
  if (r.about) {
    heading(labelOf(r, "about"));
    paragraph(r.about, font, 9);
    y -= 8;
  }
  if (r.findings?.length) {
    heading(labelOf(r, "findings"));
    for (const f of r.findings) {
      if (y - 9 < bottom) newPage();
      text("•", MARGIN + 2, font, 9, f.problem ? RED : INK);
      paragraph(f.text, f.problem ? bold : font, 9, f.problem ? RED : INK, 12);
    }
    y -= 8;
  }
  if (r.figures?.length) {
    heading(labelOf(r, "figures"));
    for (const f of r.figures) {
      paragraph(`${f.label}: ${f.value}`, f.problem ? bold : font, 9, f.problem ? RED : INK);
    }
    y -= 8;
  }

  const drawSection = (s: Section) => {
    if (y - 40 < bottom) newPage();
    if (s.heading) {
      text(s.heading, MARGIN, bold, 11);
      y -= 16;
    }
    if (!s.columns.length) return;
    const { size: body, headSize, widths, headerLines } = pdfColumnLayout(s, font, bold, usable);
    const lineH = body + 2;
    const rowH = body + 5;
    const lines = Math.max(1, ...headerLines.map((l) => l.length));
    const headH = lines * (headSize + 2) + 4;
    const right = s.columns.map(
      (c) => c.kind === "number" || c.kind === "pence" || c.kind === "percent",
    );
    const header = () => {
      page.drawRectangle({
        x: MARGIN,
        y: y - headH + headSize + 1,
        width: usable,
        height: headH,
        color: GREY,
      });
      let x = MARGIN;
      s.columns.forEach((_, j) => {
        headerLines[j].forEach((line, k) => {
          const w = bold.widthOfTextAtSize(line, headSize);
          page.drawText(line, {
            x: right[j] ? x + widths[j] - PAD / 2 - w : x + PAD / 2,
            y: y - k * (headSize + 2),
            size: headSize,
            font: bold,
            color: INK,
          });
        });
        x += widths[j];
      });
      y -= headH + 2;
    };
    header();
    if (!s.rows.length && s.empty) {
      text(s.empty, MARGIN + PAD / 2, font, body, MUTED);
      y -= rowH;
    }
    const drawRow = (row: Cell[], rowIndex: number | null) => {
      const isTotal = rowIndex === null;
      const f = isTotal ? bold : font;
      const cells = s.columns.map((c, j) =>
        cellLines(pdfSafe(displayCell(row[j] ?? null, c.kind)), f, body, widths[j] - PAD),
      );
      const extra = (Math.max(...cells.map((l) => l.length)) - 1) * lineH;
      if (y - extra < bottom) {
        newPage();
        header();
      }
      let x = MARGIN;
      cells.forEach((lines, j) => {
        const red = isProblem(s, rowIndex ?? "total", j);
        lines.forEach((value, k) => {
          if (!value) return;
          const cf = red ? bold : f;
          const w = cf.widthOfTextAtSize(value, body);
          page.drawText(value, {
            x: right[j] ? x + widths[j] - PAD / 2 - w : x + PAD / 2,
            y: y - k * lineH,
            size: body,
            font: cf,
            color: red ? RED : INK,
          });
        });
        x += widths[j];
      });
      if (isTotal) {
        page.drawLine({
          start: { x: MARGIN, y: y + body + 1 },
          end: { x: MARGIN + usable, y: y + body + 1 },
          thickness: 1,
          color: INK,
        });
      }
      page.drawLine({
        start: { x: MARGIN, y: y - extra - 4 },
        end: { x: MARGIN + usable, y: y - extra - 4 },
        thickness: 0.4,
        color: RULE,
      });
      y -= rowH + extra;
    };
    s.rows.forEach((row, k) => drawRow(row, k));
    if (s.total) drawRow(s.total, null);
    y -= 12;
  };
  r.sections.forEach(drawSection);
  if (r.glossary?.length) {
    heading(labelOf(r, "glossary"));
    for (const [k, v] of r.glossary) {
      paragraph(k, bold, 8.5);
      paragraph(v, font, 8.5, MUTED, 8);
      y -= 2;
    }
  }

  const pages = doc.getPages();
  const foot = r.footnote ? pdfSafe(r.footnote) : "";
  pages.forEach((p, i) => {
    const label = pdfSafe(
      labels.page.replace("{n}", String(i + 1)).replace("{m}", String(pages.length)),
    );
    const w = font.widthOfTextAtSize(label, 8);
    p.drawText(label, { x: size[0] - MARGIN - w, y: MARGIN, size: 8, font, color: MUTED });
    if (foot)
      p.drawText(fit(foot, font, 8, usable - w - 12), {
        x: MARGIN,
        y: MARGIN,
        size: 8,
        font,
        color: MUTED,
      });
  });
  return doc.save();
}
