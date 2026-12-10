import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { DEFAULT_LABELS, displayCell, londonStamp, type ReportFile, type Section } from "./model";

/** Characters in Windows-1252 above 0x7E that are not Latin-1 (all Helvetica can draw). */
const CP1252_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
/** Letters that do not decompose under NFD. */
const FOLD: Record<string, string> = { Ł: "L", ł: "l", Đ: "D", đ: "d", ı: "i", Ħ: "H", ħ: "h" };

function drawable(ch: string): boolean {
  const c = ch.codePointAt(0)!;
  return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || CP1252_EXTRA.has(ch);
}

/**
 * Text Helvetica (WinAnsi) can draw: accents are folded to the base letter, white space
 * becomes a space, anything else (emoji, non-Latin scripts, maths signs) becomes "?".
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
const BODY = 8;
const HEAD = 7.5;
const ROW_H = 13;
const GREY = rgb(0.94, 0.95, 0.96);
const INK = rgb(0.08, 0.15, 0.24);
const MUTED = rgb(0.35, 0.4, 0.46);
const RULE = rgb(0.85, 0.87, 0.9);

/** Cut text with "…" so it fits the width. */
function fit(text: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (font.widthOfTextAtSize(text.slice(0, mid) + "…", size) <= width) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + "…" : "";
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

  const drawSection = (s: Section) => {
    const shares = s.columns.map((c) => c.width ?? 1);
    const total = shares.reduce((a, b) => a + b, 0) || 1;
    const widths = shares.map((w) => (w / total) * usable);
    const right = s.columns.map(
      (c) => c.kind === "number" || c.kind === "pence" || c.kind === "percent",
    );
    const header = () => {
      page.drawRectangle({ x: MARGIN, y: y - 4, width: usable, height: ROW_H, color: GREY });
      let x = MARGIN;
      s.columns.forEach((c, j) => {
        const label = fit(pdfSafe(c.label), bold, HEAD, widths[j] - 6);
        const w = bold.widthOfTextAtSize(label, HEAD);
        page.drawText(label, {
          x: right[j] ? x + widths[j] - 3 - w : x + 3,
          y,
          size: HEAD,
          font: bold,
          color: INK,
        });
        x += widths[j];
      });
      y -= ROW_H;
    };
    if (y - ROW_H * 3 < bottom) newPage();
    if (s.heading) {
      text(s.heading, MARGIN, bold, 11);
      y -= 16;
    }
    if (!s.columns.length) return;
    header();
    if (!s.rows.length && s.empty) {
      text(s.empty, MARGIN + 3, font, BODY, MUTED);
      y -= ROW_H;
    }
    for (const row of s.rows) {
      if (y < bottom) {
        newPage();
        header();
      }
      let x = MARGIN;
      s.columns.forEach((c, j) => {
        const value = fit(pdfSafe(displayCell(row[j] ?? null, c.kind)), font, BODY, widths[j] - 6);
        if (value) {
          const w = font.widthOfTextAtSize(value, BODY);
          page.drawText(value, {
            x: right[j] ? x + widths[j] - 3 - w : x + 3,
            y,
            size: BODY,
            font,
            color: INK,
          });
        }
        x += widths[j];
      });
      page.drawLine({
        start: { x: MARGIN, y: y - 4 },
        end: { x: MARGIN + usable, y: y - 4 },
        thickness: 0.4,
        color: RULE,
      });
      y -= ROW_H;
    }
    y -= 12;
  };
  r.sections.forEach(drawSection);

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
