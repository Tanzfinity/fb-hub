import { describe, expect, it } from "vitest";
import { consultation, ruleOn, warnings, type ChangeRule } from "./changes";

const RULES: ChangeRule[] = [
  {
    from: "2013-04-06",
    exact: true,
    least: 20,
    large: 100,
    days: 30,
    days_large: 45,
    whole_business: false,
    whole_least: null,
    source: "https://www.gov.uk/staff-redundant/redundancy-consultations",
    checked_on: "2026-12-29",
  },
  {
    from: "2027-04-01",
    exact: false,
    least: 20,
    large: 100,
    days: 30,
    days_large: 45,
    whole_business: true,
    whole_least: null,
    source: "https://www.acas.org.uk/employment-rights-act-2025",
    checked_on: "2026-12-29",
  },
];
const [NOW, APRIL] = RULES;

describe("consultation, redundancies at one workplace within 90 days", () => {
  it("X1 19 people: no set number of days", () => {
    expect(consultation(NOW, { here: 19, whole: null, starts: "2027-01-10" })).toEqual({
      days: null,
      earliest: null,
      wholeUnknown: false,
    });
  });
  it("X1 20 and 99 people: 30 days", () => {
    for (const here of [20, 99])
      expect(consultation(NOW, { here, whole: null, starts: "2027-01-10" })).toEqual({
        days: 30,
        earliest: "2027-02-09",
        wholeUnknown: false,
      });
  });
  it("X1 100 people: 45 days", () => {
    expect(consultation(NOW, { here: 100, whole: null, starts: "2027-01-10" })).toEqual({
      days: 45,
      earliest: "2027-02-24",
      wholeUnknown: false,
    });
  });
  it("counts whole days over 29 February and over the clocks changing", () => {
    const earliest = (here: number, starts: string) =>
      consultation(NOW, { here, whole: null, starts })?.earliest;
    expect(earliest(20, "2028-01-30")).toBe("2028-02-29");
    expect(earliest(20, "2027-01-30")).toBe("2027-03-01");
    expect(earliest(99, "2027-03-01")).toBe("2027-03-31");
    expect(earliest(100, "2026-10-01")).toBe("2026-11-15");
  });
  it("no number yet, or no start: nothing made up", () => {
    expect(consultation(NOW, { here: null, whole: null, starts: "2027-01-10" })).toBeNull();
    expect(consultation(NOW, { here: 20, whole: null, starts: null })?.earliest).toBeNull();
  });
  it("X2 from April 2027 the whole business counts, and its number isn't published", () => {
    const small = { here: 19, whole: 60, starts: null };
    expect(consultation(APRIL, small)?.wholeUnknown).toBe(true);
    expect(consultation(NOW, small)?.wholeUnknown).toBe(false);
    // Under 20 in the whole business: no number under 20 can be set.
    expect(consultation(APRIL, { here: 5, whole: 19, starts: null })?.wholeUnknown).toBe(false);
    // Not asked yet: not known either.
    expect(consultation(APRIL, { here: 5, whole: null, starts: null })?.wholeUnknown).toBe(true);
  });
  it("X2 uses the number of the whole business once it is published", () => {
    const published = { ...APRIL, whole_least: 250 };
    expect(consultation(published, { here: 5, whole: 249, starts: null })).toMatchObject({
      days: null,
      wholeUnknown: false,
    });
    expect(consultation(published, { here: 5, whole: 250, starts: null })).toMatchObject({
      days: 30,
      wholeUnknown: false,
    });
  });
});

describe("ruleOn", () => {
  it("takes the rule of the first day somebody would leave, or of today", () => {
    expect(ruleOn(RULES, { today: "2026-12-29", first: null })).toBe(NOW);
    expect(ruleOn(RULES, { today: "2026-12-29", first: "2027-03-31" })).toBe(NOW);
    expect(ruleOn(RULES, { today: "2026-12-29", first: "2027-04-01" })).toBe(APRIL);
    expect(ruleOn(RULES, { today: "2027-04-01", first: "2027-02-01" })).toBe(APRIL);
  });
});

describe("warnings", () => {
  const plan = {
    here: 20,
    whole: null,
    starts: "2027-01-10",
    first: "2027-02-08",
    today: "2027-01-01",
  };
  it("says when the first day is too early, never that it is fine", () => {
    expect(warnings(NOW, plan)).toContain("tooEarly");
    expect(warnings(NOW, { ...plan, first: "2027-02-09" })).toEqual([]);
  });
  it("says when the notice to the Redundancy Payments Service would be late", () => {
    expect(warnings(NOW, { ...plan, today: "2027-01-20", first: "2027-02-09" })).toContain(
      "rpsLate",
    );
  });
  it("says when somebody would leave before consultation starts, for any number", () => {
    expect(warnings(NOW, { ...plan, here: 3, first: "2027-01-09" })).toEqual(["beforeStart"]);
  });
});
