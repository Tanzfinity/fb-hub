import { describe, expect, it } from "vitest";
import { PLAN_COLUMNS, planRowProblems } from "./haccp-rows";

const today = "2026-12-10";

describe("planRowProblems", () => {
  it("marks the version column when a property has no published plan", () => {
    const red = planRowProblems({ versionNo: null, reviewDue: null, problems: 0 }, today);
    expect(red).toContain(PLAN_COLUMNS.version);
  });

  it("marks the review column when the review date has passed", () => {
    const red = planRowProblems({ versionNo: 2, reviewDue: "2026-12-09", problems: 0 }, today);
    expect(red).toEqual([PLAN_COLUMNS.reviewDue]);
  });

  it("does not mark a review due today", () => {
    expect(planRowProblems({ versionNo: 2, reviewDue: today, problems: 0 }, today)).toEqual([]);
  });

  it("marks the problems column when monitoring found problems", () => {
    const red = planRowProblems({ versionNo: 1, reviewDue: "2027-06-01", problems: 2 }, today);
    expect(red).toEqual([PLAN_COLUMNS.problems]);
  });
});
