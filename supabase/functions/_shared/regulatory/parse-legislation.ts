// Regulatory Intelligence: legislation.gov.uk data XML (CLML) to plain-text provisions (spec §8).
// One section per provision (<P1>) in the body and schedules, anchored by its own id, headed by
// its group title. Commentaries, footnotes, notes and metadata stay out of the text.
// changesPending: legislation.gov.uk lists effects it has not yet applied to this text
// (<ukm:UnappliedEffect RequiresApplied="true">); the reader shows "not all amendments applied".
import { decodeEntities, type Section } from "./sections.ts";

function plain(xml: string): string {
  const text = xml
    .replace(/<(FootnoteRef|CommentaryRef|MarginNoteRef)\b[^>]*\/>/g, "")
    .replace(
      /<Pnumber\b[^>]*>([\s\S]*?)<\/Pnumber>/g,
      (_m, n: string) => `\n(${n.replace(/<[^>]*>/g, "").trim()}) `,
    )
    .replace(
      /<\/?(P\d|P\dpara|Para|Text|BlockAmendment|Tabular|ListItem|UnorderedList|OrderedList)\b[^>]*>/g,
      "\n",
    )
    .replace(/<[^>]*>/g, "");
  return decodeEntities(text)
    .replace(/<[^>]*>/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .replace(/\((\S+)\)\n/g, "($1) ");
}

function regions(xml: string): string[] {
  const out: string[] = [];
  for (const tag of ["Body", "Schedules"]) {
    const re = new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}>`, "g");
    for (const m of xml.matchAll(re)) out.push(m[0]);
  }
  return out;
}

export function legislationSections(xml: string): { sections: Section[]; changesPending: boolean } {
  if (!/<Legislation\b/.test(xml)) return { sections: [], changesPending: false };
  const changesPending = /<(?:\w+:)?UnappliedEffect\b[^>]*\bRequiresApplied="true"/.test(xml);
  const sections: Section[] = [];
  const seen = new Set<string>();
  let n = 0;
  for (const region of regions(xml)) {
    const re = /<P1\b([^>]*)>([\s\S]*?)<\/P1>/g;
    let prevEnd = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(region))) {
      n += 1;
      const before = region.slice(prevEnd, m.index);
      const groupAt = before.lastIndexOf("<P1group");
      const title =
        groupAt >= 0
          ? /<Title\b[^>]*>([\s\S]*?)<\/Title>/.exec(before.slice(groupAt))?.[1]
          : undefined;
      const heading = title ? plain(title).replace(/\n/g, " ") || null : null;
      // The provision's own number is its label, not part of its text.
      const body = m[2].replace(/^\s*<Pnumber\b[^>]*>([\s\S]*?)<\/Pnumber>/, "");
      const text = plain(body);
      prevEnd = re.lastIndex;
      if (!text) continue;
      let anchor = /\bid="([^"]+)"/.exec(m[1])?.[1] ?? `provision-${n}`;
      if (seen.has(anchor)) anchor = `${anchor}-${n}`;
      seen.add(anchor);
      sections.push({ anchor, heading, text });
    }
  }
  return { sections, changesPending };
}

const EXTENT: Record<string, "england" | "wales" | "scotland" | "northern_ireland"> = {
  E: "england",
  W: "wales",
  S: "scotland",
  "N.I.": "northern_ireland",
};

/**
 * The document's own stated extent (RestrictExtent on <Legislation>, e.g. "E+W"), or null when it
 * states none (made instruments usually do not). Never inferred from anything else.
 */
export function legislationExtent(
  xml: string,
): ("england" | "wales" | "scotland" | "northern_ireland")[] | null {
  const attr = /<Legislation\b[^>]*\bRestrictExtent="([^"]*)"/.exec(xml)?.[1];
  if (!attr) return null;
  const out = attr
    .split("+")
    .map((p) => EXTENT[p.trim()])
    .filter((n): n is NonNullable<typeof n> => !!n);
  return out.length ? out : null;
}
