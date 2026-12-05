import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The published legal pages (Phase 8E, owner approved 05/12/2026).
 * The text lives in docs/legal/drafts/<slug>.md, one source for the website and
 * for the solicitor's review. The website shows each file up to its closing
 * "Drafting notes" section, which is never published.
 * Pages are built at build time (static), so the files are read once per build.
 */

export const legalSlugs = [
  "company-information",
  "website-terms-of-use",
  "terms-of-service",
  "pilot-terms",
  "acceptable-use-policy",
  "privacy-notice",
  "staff-privacy-notice-template",
  "cookie-notice",
  "data-processing-agreement",
  "sub-processors",
  "ai-assistant-notice",
  "accessibility-statement",
  "complaints",
] as const;

export type LegalSlug = (typeof legalSlugs)[number];

export function isLegalSlug(s: string): s is LegalSlug {
  return (legalSlugs as readonly string[]).includes(s);
}

/** Removes the drafting notes (and anything after them) from a draft. */
export function publishedText(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const cut = lines.findIndex((l) => /^#{1,3}\s.*drafting notes/i.test(l));
  const kept = cut < 0 ? lines : lines.slice(0, cut);
  // Drop a trailing rule left in front of the notes.
  while (kept.length && /^(-{3,}|\s*)$/.test(kept[kept.length - 1])) kept.pop();
  return kept.join("\n");
}

export async function readLegalDocument(slug: LegalSlug): Promise<string> {
  const file = path.join(process.cwd(), "docs", "legal", "drafts", `${slug}.md`);
  return publishedText(await readFile(file, "utf8"));
}
