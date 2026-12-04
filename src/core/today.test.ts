import { describe, expect, it } from "vitest";
import {
  checklistSummary,
  cleaningSummary,
  isoWeekday,
  plannedHours,
  temperatureSummary,
} from "./today";

describe("Today screen helpers", () => {
  it("gives ISO weekdays", () => {
    expect(isoWeekday("2026-12-07")).toBe(1); // Monday
    expect(isoWeekday("2026-12-06")).toBe(7); // Sunday
  });

  it("summarises temperatures, cleaning and checklists", () => {
    expect(
      temperatureSummary(
        ["a", "b", "c"],
        [
          { equipment_id: "a", in_range: true },
          { equipment_id: "a", in_range: false },
          { equipment_id: "b", in_range: true },
        ],
      ),
    ).toEqual({ done: 2, total: 3, problem: 1 });
    expect(
      cleaningSummary([
        { status: "done" },
        { status: "late" },
        { status: "due" },
        { status: "missed" },
      ]),
    ).toEqual({ done: 2, total: 4, problem: 1 });
    expect(
      checklistSummary([
        { run_status: "completed", is_overdue: false },
        { run_status: null, is_overdue: true },
      ]),
    ).toEqual({ done: 1, total: 2, problem: 1 });
  });

  it("counts paid hours within the day", () => {
    const day = ["2026-12-04T00:00:00Z", "2026-12-05T00:00:00Z"] as const;
    expect(
      plannedHours(
        [
          { starts_at: "2026-12-04T09:00:00Z", ends_at: "2026-12-04T17:00:00Z", break_minutes: 30 },
          // Overnight shift: only the half before midnight counts, with half the break.
          { starts_at: "2026-12-04T20:00:00Z", ends_at: "2026-12-05T04:00:00Z", break_minutes: 60 },
        ],
        ...day,
      ),
    ).toBe(11);
  });
});
