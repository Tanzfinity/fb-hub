import { describe, expect, it } from "vitest";
import {
  checklistSummary,
  cleaningSummary,
  isoWeekday,
  plannedHours,
  temperatureSummary,
  withoutElsewhere,
} from "./today";

describe("Today screen helpers", () => {
  it("gives ISO weekdays", () => {
    expect(isoWeekday("2026-12-07")).toBe(1); // Monday
    expect(isoWeekday("2026-12-06")).toBe(7); // Sunday
  });

  it("leaves out another department's equipment and its readings, never equipment with none", () => {
    const homes = [
      { equipment_id: "bar", department_id: "d1", department_kind: "bar", in_use: true },
      { equipment_id: "mine", department_id: "d2", department_kind: "kitchen", in_use: true },
    ];
    const readings = ["bar", "none", "removed"].map((id) => ({ equipment_id: id }));
    expect(
      withoutElsewhere(
        [{ id: "bar" }, { id: "mine" }, { id: "none" }],
        readings,
        homes,
        (h) => h.department_id !== "d2",
      ),
    ).toEqual({
      equipment: [{ id: "mine" }, { id: "none" }],
      logs: [{ equipment_id: "none" }, { equipment_id: "removed" }],
      left: 1,
    });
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
