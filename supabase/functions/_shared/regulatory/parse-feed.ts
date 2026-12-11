// Regulatory Intelligence: Atom and RSS 2.0 feeds to entries (spec §8 adapters).
// Anything that is not a well-formed feed (an HTML error page answered with 200, broken XML)
// gives no entries, so a source never looks "working" on a page that is not its feed.
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { upgradeKnownHttp } from "./canonical.ts";
import { inlineText, type Entry } from "./sections.ts";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  processEntities: true,
  htmlEntities: true,
  parseTagValue: false,
  trimValues: true,
  isArray: (name) => name === "entry" || name === "item" || name === "link",
});

type Node = Record<string, unknown>;

function textOf(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return textOf(v[0]);
  if (typeof v === "object") return textOf((v as Node)["#text"]);
  return "";
}

function clean(v: unknown): string | null {
  const t = inlineText(textOf(v));
  return t.length ? t : null;
}

function httpsOnly(raw: string): string | null {
  const url = upgradeKnownHttp(raw.trim());
  try {
    return new URL(url).protocol === "https:" ? new URL(url).toString() : null;
  } catch {
    return null;
  }
}

/** The entry's own page: a link with no rel, else rel="alternate" text/html, else any alternate. */
function atomLink(links: unknown): string | null {
  const list = (Array.isArray(links) ? links : []) as Node[];
  const href = (l: Node | undefined) => (l ? String(l["@_href"] ?? "") : "");
  const pick =
    list.find((l) => l["@_rel"] === undefined && href(l)) ??
    list.find(
      (l) =>
        l["@_rel"] === "alternate" &&
        String(l["@_type"] ?? "text/html").startsWith("text/html") &&
        href(l),
    ) ??
    list.find((l) => l["@_rel"] === "alternate" && href(l));
  return pick ? httpsOnly(href(pick)) : null;
}

function isoOrNull(raw: string | null): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseFeed(xml: string): Entry[] {
  if (!xml || !xml.trimStart().startsWith("<") || XMLValidator.validate(xml) !== true) return [];
  let doc: Node;
  try {
    doc = parser.parse(xml) as Node;
  } catch {
    return [];
  }
  const out: Entry[] = [];

  const feed = doc.feed as Node | undefined;
  if (feed && typeof feed === "object") {
    for (const e of (feed.entry as Node[] | undefined) ?? []) {
      const url = atomLink(e.link);
      const title = clean(e.title);
      if (!url || !title) continue;
      out.push({
        url,
        title,
        publishedAt: clean(e.published),
        updatedAt: clean(e.updated),
        summary: clean(e.summary) ?? clean(e.content),
        externalId: clean(e.id),
      });
    }
    return out;
  }

  const channel = (doc.rss as Node | undefined)?.channel as Node | undefined;
  if (channel && typeof channel === "object") {
    for (const i of (channel.item as Node[] | undefined) ?? []) {
      const link = clean(i.link);
      const url = link ? httpsOnly(link) : null;
      const title = clean(i.title);
      if (!url || !title) continue;
      out.push({
        url,
        title,
        publishedAt: isoOrNull(clean(i.pubDate)),
        updatedAt: null,
        summary: clean(i.description),
        externalId: clean(i.guid),
      });
    }
  }
  return out;
}
