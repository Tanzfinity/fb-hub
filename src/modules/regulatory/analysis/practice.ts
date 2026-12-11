import type { AnalysisFields, AnalysisSection, Claim, DateClaim, VersionChanges } from "./schema";

/** Always in a practice explanation, so nobody mistakes it for an interpretation. */
export const PRACTICE_LINE =
  "Practice explanation: picked from the text automatically, not interpreted.";

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const IN_FORCE =
  /comes? into force on (\d{1,2})(?:st|nd|rd|th)? (January|February|March|April|May|June|July|August|September|October|November|December) (\d{4})/gi;
const DUTY = /\bmust\b|\bshall\b|\bis required to\b/i;

/** Abbreviations in legal text whose full stop does not end a sentence ("No. 7", "reg. 2"). */
const ABBREVIATION =
  /(?:^|[\s(])(?:No|Nos|reg|regs|art|arts|para|paras|s|ss|Sch|e\.g|i\.e|cf|etc)\.$/i;

/** Sentences of a body, trimmed, short enough to quote (8–400 characters). */
function sentences(body: string): string[] {
  const parts: string[] = [];
  for (const line of body.split(/\n+/)) {
    let current = "";
    for (const piece of line.split(/(?<=[.;:!?])\s+/)) {
      current = current ? `${current} ${piece}` : piece;
      if (!ABBREVIATION.test(current)) {
        parts.push(current);
        current = "";
      }
    }
    if (current) parts.push(current);
  }
  return parts.map((s) => s.trim()).filter((s) => s.length >= 8 && s.length <= 400);
}

function claim(anchor: string, sentence: string): Claim {
  return { text: sentence, anchors: [anchor], quote: sentence };
}

/**
 * A free, deterministic explanation built only from the document's own words: the opening
 * sentence of each changed section (or of the first sections), sentences that state a duty, and
 * the dates it says it comes into force. Nothing is interpreted. Pure.
 */
export function practiceAnalysis(
  sections: readonly AnalysisSection[],
  changes: VersionChanges,
): AnalysisFields {
  const touched = new Set([...(changes?.added ?? []), ...(changes?.changed ?? [])]);
  const pointSections = touched.size > 0 ? sections.filter((s) => touched.has(s.anchor)) : sections;
  const points: Claim[] = [];
  for (const s of pointSections) {
    if (points.length >= 5) break;
    const first = sentences(s.body)[0];
    if (first) points.push(claim(s.anchor, first));
  }
  const duties: Claim[] = [];
  const dates: DateClaim[] = [];
  for (const s of sections) {
    for (const sentence of sentences(s.body)) {
      if (duties.length < 8 && DUTY.test(sentence)) duties.push(claim(s.anchor, sentence));
    }
    const bodySentences = sentences(s.body);
    for (const m of s.body.matchAll(IN_FORCE)) {
      if (dates.length >= 8) break;
      const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
      const date = `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
      if (dates.some((d) => d.date === date)) continue;
      dates.push({
        text: bodySentences.find((x) => x.includes(m[0])) ?? m[0],
        anchors: [s.anchor],
        quote: m[0],
        date,
        kind: "in_force",
      });
    }
  }
  return { points, duties, dates, still_to_verify: [PRACTICE_LINE] };
}
