import { describe, expect, it } from "vitest";
import { checklistOutcome, checklistsDue, cleaningOutcome, cleaningPeriods } from "./due";

const tpl = {
  id: "t1",
  location_id: null,
  frequency: "daily",
  weekdays: [1, 2, 3, 4, 5],
  due_time: "11:00:00",
  current_version_id: "v1",
  created_at: "2026-11-01T09:00:00Z",
  archived_at: null,
};

describe("checklistsDue", () => {
  it("lists each scheduled weekday at every property the checklist covers", () => {
    // 30/11/2026 is a Monday; Saturday 05/12 and Sunday 06/12 are not scheduled.
    const due = checklistsDue([tpl], ["a", "b"], "2026-11-30", "2026-12-06");
    expect(due).toHaveLength(10);
    expect(due[0]).toMatchObject({ day: "2026-11-30", templateId: "t1", locationId: "a" });
  });

  it("skips properties a property-only checklist does not cover, drafts and archived days", () => {
    const due = checklistsDue(
      [
        { ...tpl, location_id: "b" },
        { ...tpl, id: "t2", current_version_id: null },
        { ...tpl, id: "t3", archived_at: "2026-12-01T10:00:00Z" },
      ],
      ["a", "b"],
      "2026-11-30",
      "2026-12-02",
    );
    expect(due.map((d) => `${d.templateId}@${d.locationId}`)).toEqual([
      "t1@b",
      "t3@a",
      "t3@b",
      "t1@b",
      "t1@b",
    ]);
  });

  it("ignores on-demand checklists and days before the checklist existed", () => {
    expect(
      checklistsDue([{ ...tpl, frequency: "on_demand" }], ["a"], "2026-11-30", "2026-12-01"),
    ).toEqual([]);
    expect(
      checklistsDue(
        [{ ...tpl, created_at: "2026-12-01T08:00:00Z" }],
        ["a"],
        "2026-11-30",
        "2026-12-01",
      ),
    ).toHaveLength(1);
  });
});

describe("checklistOutcome", () => {
  const now = "2026-12-03T10:00";
  it("is on time when completed by the due time, late after it", () => {
    expect(checklistOutcome("2026-12-01", "11:00:00", "2026-12-01T10:59", now)).toBe("onTime");
    expect(checklistOutcome("2026-12-01", "11:00:00", "2026-12-01T11:01", now)).toBe("late");
    expect(checklistOutcome("2026-12-01", null, "2026-12-01T23:00", now)).toBe("onTime");
  });

  it("is missed once its day has passed without completion; not yet due today before the time", () => {
    expect(checklistOutcome("2026-12-01", "11:00:00", null, now)).toBe("missed");
    expect(checklistOutcome("2026-12-03", "11:00:00", null, now)).toBe("notDue");
    expect(checklistOutcome("2026-12-03", "09:00:00", null, now)).toBe("missed");
    expect(checklistOutcome("2026-12-03", null, null, now)).toBe("notDue");
  });
});

describe("cleaningPeriods", () => {
  it("daily: one period per day from the task's start", () => {
    expect(cleaningPeriods("daily", "2026-12-02", "2026-11-30", "2026-12-03")).toEqual([
      { start: "2026-12-02", end: "2026-12-02" },
      { start: "2026-12-03", end: "2026-12-03" },
    ]);
  });

  it("weekly: Monday to Sunday weeks overlapping the period", () => {
    expect(cleaningPeriods("weekly", "2026-11-01", "2026-12-02", "2026-12-08")).toEqual([
      { start: "2026-11-30", end: "2026-12-06" },
      { start: "2026-12-07", end: "2026-12-13" },
    ]);
  });

  it("monthly: calendar months overlapping the period", () => {
    expect(cleaningPeriods("monthly", "2026-01-01", "2026-11-20", "2026-12-05")).toEqual([
      { start: "2026-11-01", end: "2026-11-30" },
      { start: "2026-12-01", end: "2026-12-31" },
    ]);
  });
});

describe("cleaningOutcome", () => {
  it("done, done late, missed once the period has ended, otherwise still due", () => {
    expect(cleaningOutcome({ late: false }, "2026-12-01", "2026-12-03")).toBe("done");
    expect(cleaningOutcome({ late: true }, "2026-12-01", "2026-12-03")).toBe("late");
    expect(cleaningOutcome(null, "2026-12-01", "2026-12-03")).toBe("missed");
    expect(cleaningOutcome(null, "2026-12-03", "2026-12-03")).toBe("due");
  });
});
