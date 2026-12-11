// Regulatory Intelligence: page watch (spec §8) — links on an official listing page.
// The selector is deliberately small: "a", "a.class" or "a.class1.class2" (every class must be
// present). Only links that resolve to https are kept; titles are plain text.
import { upgradeKnownHttp } from "./canonical.ts";
import { decodeEntities, inlineText, type Entry } from "./sections.ts";

export function pageWatchEntries(html: string, selector: string, pageUrl: string): Entry[] {
  const [tag, ...classes] = selector.trim().split(".");
  if (tag.toLowerCase() !== "a") return [];
  const out: Entry[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const attrs = m[1];
    const cls = (/\bclass\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? "").split(/\s+/);
    if (!classes.every((c) => cls.includes(c))) continue;
    const href = /\bhref\s*=\s*"([^"]*)"/i.exec(attrs)?.[1];
    if (!href) continue;
    let url: URL;
    try {
      url = new URL(upgradeKnownHttp(decodeEntities(href)), pageUrl);
    } catch {
      continue;
    }
    if (url.protocol !== "https:") continue;
    const title = inlineText(m[2]);
    const key = url.toString();
    if (!title || seen.has(key)) continue;
    seen.add(key);
    out.push({
      url: key,
      title,
      publishedAt: null,
      updatedAt: null,
      summary: null,
      externalId: null,
    });
  }
  return out;
}
