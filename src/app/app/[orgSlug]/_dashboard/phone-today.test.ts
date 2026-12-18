import { describe, expect, it } from "vitest";
import { checksDone, topNeeds } from "./phone-today-shape";

const NOW = Date.parse("2026-12-18T10:00:00Z");
const item = (id: string, severity: number, due_at: string | null) => ({ id, severity, due_at });

describe("topNeeds", () => {
  it("puts the most severe first, then overdue, then the soonest due, undated last", () => {
    const rows = [
      item("later", 2, "2026-12-18T15:00:00Z"),
      item("undated", 2, null),
      item("overdue", 2, "2026-12-18T09:00:00Z"),
      item("critical", 1, null),
      item("low", 3, "2026-12-18T08:00:00Z"),
    ];
    expect(topNeeds(rows, NOW, 10).map((r) => r.id)).toEqual([
      "critical",
      "overdue",
      "later",
      "undated",
      "low",
    ]);
  });

  it("keeps at most the number asked for and leaves the input alone", () => {
    const rows = [item("a", 3, null), item("b", 1, null), item("c", 2, null)];
    expect(topNeeds(rows, NOW, 2).map((r) => r.id)).toEqual(["b", "c"]);
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
});

describe("checksDone", () => {
  it("counts completed runs out of today's checklists", () => {
    expect(
      checksDone([
        { run_status: "completed" },
        { run_status: "in_progress" },
        { run_status: null },
      ]),
    ).toEqual({ done: 1, total: 3 });
  });
});
