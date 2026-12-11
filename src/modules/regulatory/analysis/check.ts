import type { AnalysisFields, AnalysisSection, Claim } from "./schema";

/** Added to "still to verify" (once) when any statement had to be removed. */
export const UNMATCHED_LINE = "A statement could not be matched to the text and was removed.";

/** Lower case, straight quotes and hyphens, single spaces: so a faithful quote matches. */
export function normaliseText(s: string): string {
  return s
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Keeps a claim only if every anchor it cites exists and its quote appears in at least one of
 * them. Missing evidence is never filled in: a removed claim leaves one "still to verify" line.
 */
export function checkCitations(
  fields: AnalysisFields,
  sections: readonly AnalysisSection[],
): { fields: AnalysisFields; dropped: number } {
  const bodies = new Map(sections.map((s) => [s.anchor, normaliseText(s.body)]));
  let dropped = 0;
  const keep = <T extends Claim>(list: readonly T[]): T[] =>
    list.filter((c) => {
      const quote = normaliseText(c.quote);
      const ok =
        quote.length > 0 &&
        c.anchors.every((a) => bodies.has(a)) &&
        c.anchors.some((a) => bodies.get(a)!.includes(quote));
      if (!ok) dropped += 1;
      return ok;
    });
  const out: AnalysisFields = {
    points: keep(fields.points),
    duties: keep(fields.duties),
    dates: keep(fields.dates),
    still_to_verify: [...fields.still_to_verify],
  };
  if (dropped > 0 && !out.still_to_verify.includes(UNMATCHED_LINE)) {
    out.still_to_verify = [...out.still_to_verify, UNMATCHED_LINE].slice(-10);
  }
  return { fields: out, dropped };
}
