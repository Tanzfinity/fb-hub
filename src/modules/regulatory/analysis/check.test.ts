import { describe, expect, it } from "vitest";
import { checkCitations, UNMATCHED_LINE } from "./check";
import type { AnalysisFields } from "./schema";

const sections = [
  {
    anchor: "intro",
    body: "Food businesses must keep records.\nThese rules come into force on 6th January 2027.",
  },
  { anchor: "records", body: "Records must be kept for two years." },
];
const empty: AnalysisFields = { points: [], duties: [], dates: [], still_to_verify: [] };

describe("checkCitations", () => {
  it("keeps an exact quote", () => {
    const f = {
      ...empty,
      points: [{ text: "Records", anchors: ["intro"], quote: "must keep records" }],
    };
    const r = checkCitations(f, sections);
    expect(r.dropped).toBe(0);
    expect(r.fields.points).toHaveLength(1);
    expect(r.fields.still_to_verify).toEqual([]);
  });
  it("keeps a quote with curly quotes, a dash, other case and extra spaces", () => {
    const s = [{ anchor: "a", body: "The operator's duty – to keep\n  records." }];
    const f = {
      ...empty,
      duties: [{ text: "Duty", anchors: ["a"], quote: "THE OPERATOR’S DUTY - to   keep records" }],
    };
    expect(checkCitations(f, s).dropped).toBe(0);
  });
  it("drops a claim citing an unknown anchor and says so once", () => {
    const f = {
      ...empty,
      points: [
        { text: "x", anchors: ["nowhere"], quote: "must keep records" },
        { text: "y", anchors: ["intro", "missing"], quote: "must keep records" },
      ],
    };
    const r = checkCitations(f, sections);
    expect(r.dropped).toBe(2);
    expect(r.fields.points).toEqual([]);
    expect(r.fields.still_to_verify).toEqual([UNMATCHED_LINE]);
  });
  it("drops a quote that is only in another section", () => {
    const f = {
      ...empty,
      points: [{ text: "x", anchors: ["intro"], quote: "kept for two years" }],
    };
    expect(checkCitations(f, sections).dropped).toBe(1);
  });
  it("checks dates too", () => {
    const f = {
      ...empty,
      dates: [
        {
          text: "In force",
          anchors: ["intro"],
          quote: "come into force on 6th January 2027",
          date: "2027-01-06",
          kind: "in_force" as const,
        },
        {
          text: "Made up",
          anchors: ["intro"],
          quote: "comes into force in 2030",
          date: "2030-01-01",
          kind: "in_force" as const,
        },
      ],
    };
    const r = checkCitations(f, sections);
    expect(r.fields.dates).toHaveLength(1);
    expect(r.dropped).toBe(1);
  });
});
