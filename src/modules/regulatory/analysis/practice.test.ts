import { describe, expect, it } from "vitest";
import { checkCitations } from "./check";
import { PRACTICE_LINE, practiceAnalysis } from "./practice";

const sections = [
  {
    anchor: "regulation-1",
    heading: "Citation, commencement and extent",
    body: "(1) These Regulations may be cited as the Test Regulations 2026.\n(2) This Part comes into force on 6th January 2027.\n(3) Part 3 comes into force on 22nd July 2027.",
  },
  {
    anchor: "regulation-2",
    heading: "Records",
    body: "An operator must keep a record of each delivery. Records are useful.",
  },
  {
    anchor: "regulation-3",
    heading: "Training",
    body: "Staff shall be trained. The trainer is required to sign the record.",
  },
];

describe("practiceAnalysis", () => {
  it("finds dates in force", () => {
    const a = practiceAnalysis(sections, null);
    expect(a.dates.map((d) => d.date)).toEqual(["2027-01-06", "2027-07-22"]);
    expect(a.dates.every((d) => d.kind === "in_force")).toBe(true);
  });
  it("finds duties from must, shall and is required to", () => {
    const a = practiceAnalysis(sections, null);
    expect(a.duties.map((d) => d.anchors[0])).toEqual([
      "regulation-2",
      "regulation-3",
      "regulation-3",
    ]);
  });
  it("points at changed and added sections when there is a comparison", () => {
    const a = practiceAnalysis(sections, { changed: ["regulation-3"], added: ["regulation-2"] });
    expect(a.points.map((p) => p.anchors[0])).toEqual(["regulation-2", "regulation-3"]);
  });
  it("passes its own citation check", () => {
    const a = practiceAnalysis(sections, null);
    expect(checkCitations(a, sections).dropped).toBe(0);
    expect(a.still_to_verify).toContain(PRACTICE_LINE);
  });
  it("does not cut a sentence at abbreviations such as No.", () => {
    const body =
      "These Regulations may be cited as the Employment Rights Act 2025 (Commencement No. 7) (Amendment) Regulations 2026. See art. 3 and reg. 2 and s. 4 of the Act.";
    const a = practiceAnalysis([{ anchor: "regulation-1", heading: null, body }], null);
    expect(a.points[0].text).toBe(
      "These Regulations may be cited as the Employment Rights Act 2025 (Commencement No. 7) (Amendment) Regulations 2026.",
    );
  });
  it("gives each date the sentence it comes from, not a repeat of the date", () => {
    const a = practiceAnalysis(sections, null);
    expect(a.dates[0].text).toBe("(2) This Part comes into force on 6th January 2027.");
    expect(a.dates[0].quote).toBe("comes into force on 6th January 2027");
  });
  it("gives empty lists for no text", () => {
    expect(practiceAnalysis([], null)).toEqual({
      points: [],
      duties: [],
      dates: [],
      still_to_verify: [PRACTICE_LINE],
    });
  });
});
