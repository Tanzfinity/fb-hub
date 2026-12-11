// Regulatory Intelligence: shared shapes, HTML-to-text and section hashing.
// Pure: no Deno or Node APIs beyond Web Crypto (available in both). Fetched content is untrusted:
// everything leaves here as plain text, never markup.

/** One item seen in a feed, search reply or listing page. */
export type Entry = {
  url: string;
  title: string;
  publishedAt: string | null;
  updatedAt: string | null;
  summary: string | null;
  externalId: string | null;
};

/** A part of a document, as plain text, with a stable anchor. */
export type Section = { anchor: string; heading: string | null; text: string };

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  pound: "£",
  euro: "€",
  copy: "©",
};

/** Decodes HTML/XML character references; unknown names are left as written. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code =
        ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    }
    return NAMED[ref.toLowerCase()] ?? whole;
  });
}

const BLOCK =
  /<\/?(p|div|li|ul|ol|h[1-6]|tr|table|section|article|blockquote|br|dd|dt|dl|pre)\b[^>]*>/gi;

/**
 * Plain text from an HTML fragment: script, style and comments removed with their content,
 * block elements become line breaks, other tags are dropped, entities decoded, spaces tidied.
 */
export function htmlToText(html: string): string {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|template|iframe|svg|object)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|style|noscript|template|iframe|svg|object)\b[^>]*\/?>/gi, "")
    .replace(BLOCK, "\n")
    .replace(/<[^>]*>/g, "");
  // Decode after tags are gone, then drop anything that decoded into a tag (e.g. "&lt;script&gt;").
  const decoded = decodeEntities(stripped)
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<[^>]*>/g, "");
  return decoded
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0\r\f\v]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

/** One-line plain text (titles, summaries). */
export function inlineText(html: string): string {
  return htmlToText(html).replace(/\n+/g, " ").trim();
}

/** SHA-256 (hex) over each section's anchor and text, in order. */
export async function hashSections(sections: Section[]): Promise<string> {
  const joined = sections.map((s) => `${s.anchor}\u0000${s.text}`).join("\u0001");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(joined));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
