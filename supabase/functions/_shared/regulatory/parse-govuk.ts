// Regulatory Intelligence: GOV.UK Search API and Content API replies (spec §8).
// Content bodies are HTML; they leave here as plain-text sections split at <h2 id> headings.
import { htmlToText, inlineText, type Entry, type Section } from "./sections.ts";

type Json = Record<string, unknown>;

function parse(json: string): Json | null {
  try {
    const v = JSON.parse(json);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
  } catch {
    return null;
  }
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim().length ? v.trim() : null;
}

/** Results of https://www.gov.uk/api/search.json, as entries with absolute GOV.UK links. */
export function parseGovukSearch(json: string): Entry[] {
  const doc = parse(json);
  const results = doc?.results;
  if (!Array.isArray(results)) return [];
  const out: Entry[] = [];
  for (const r of results as Json[]) {
    const link = str(r.link);
    const title = str(r.title);
    if (!link || !title || !link.startsWith("/") || link.startsWith("//")) continue;
    const ts = str(r.public_timestamp);
    const summary = str(r.description);
    out.push({
      url: "https://www.gov.uk" + link,
      title: inlineText(title),
      publishedAt: ts,
      updatedAt: ts,
      summary: summary ? inlineText(summary) : null,
      externalId: str(r.content_id),
    });
  }
  return out;
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/**
 * Plain-text sections from a Content API body (details.body, or details.parts[].body for guides).
 * Text before the first heading becomes section "intro". Anchors come from the heading's id,
 * else from its words; repeated anchors get -2, -3.
 */
export function govukContentSections(json: string): Section[] {
  const doc = parse(json);
  const details = (doc?.details ?? {}) as Json;
  const bodies: string[] = [];
  if (typeof details.body === "string") bodies.push(details.body);
  if (Array.isArray(details.parts)) {
    for (const p of details.parts as Json[]) {
      const t = str(p.title);
      const b = typeof p.body === "string" ? p.body : "";
      bodies.push((t ? `<h2 id="${slug(str(p.slug) ?? t)}">${t.replace(/</g, "")}</h2>` : "") + b);
    }
  }
  const sections: Section[] = [];
  const seen = new Map<string, number>();
  const add = (anchorRaw: string, heading: string | null, html: string) => {
    const text = htmlToText(html);
    if (!text) return;
    const base = anchorRaw || "section";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    sections.push({ anchor: n === 1 ? base : `${base}-${n}`, heading, text });
  };
  for (const body of bodies) {
    const re = /<h2\b([^>]*)>([\s\S]*?)<\/h2\s*>/gi;
    let last = 0;
    let current: { anchor: string; heading: string | null } = { anchor: "intro", heading: null };
    let m: RegExpExecArray | null;
    while ((m = re.exec(body))) {
      add(current.anchor, current.heading, body.slice(last, m.index));
      const heading = inlineText(m[2]) || null;
      const id = /\bid\s*=\s*"([^"]+)"/i.exec(m[1])?.[1];
      current = { anchor: slug(id ?? heading ?? "section"), heading };
      last = re.lastIndex;
    }
    add(current.anchor, current.heading, body.slice(last));
  }
  return sections;
}

export type GovukFacts = {
  contentId: string | null;
  basePath: string | null;
  title: string | null;
  documentType: string | null;
  updatedAt: string | null;
  firstPublishedAt: string | null;
  withdrawn: boolean;
  latestChangeNote: string | null;
};

/** The facts the monitor stores beside a version; null when the reply is not a content item. */
export function govukContentFacts(json: string): GovukFacts | null {
  const doc = parse(json);
  if (!doc || !str(doc.base_path)) return null;
  const details = (doc.details ?? {}) as Json;
  const history = Array.isArray(details.change_history) ? (details.change_history as Json[]) : [];
  const latest = [...history].sort((a, b) =>
    String(b.public_timestamp ?? "").localeCompare(String(a.public_timestamp ?? "")),
  )[0];
  const withdrawn = doc.withdrawn_notice;
  return {
    contentId: str(doc.content_id),
    basePath: str(doc.base_path),
    title: str(doc.title) ? inlineText(String(doc.title)) : null,
    documentType: str(doc.document_type),
    updatedAt: str(doc.public_updated_at),
    firstPublishedAt: str(doc.first_published_at),
    withdrawn:
      !!withdrawn && typeof withdrawn === "object" && Object.keys(withdrawn as Json).length > 0,
    latestChangeNote: latest && str(latest.note) ? inlineText(String(latest.note)) : null,
  };
}
