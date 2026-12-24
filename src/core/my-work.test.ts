import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { groupWork, WORK_GROUPS, workCount, workGroupOf, type WorkItem } from "./my-work";

const NOW = Date.parse("2026-12-24T12:00:00Z");
let n = 0;
const item = (kind: string, over: Partial<WorkItem> = {}): WorkItem => ({
  kind,
  ref_id: `r${String(++n).padStart(3, "0")}`,
  title: kind,
  detail: "",
  link: "/tasks/1",
  severity: 3,
  due_at: null,
  snoozed_until: null,
  ...over,
});

const messages = JSON.parse(readFileSync("src/messages/en-GB.json", "utf8")) as {
  actionCentre: { kinds: Record<string, string> };
};

describe("my work: one list (24/12/2026)", () => {
  it("puts every known kind in one group", () => {
    const by = { checks: 0, approve: 0, team: 0 };
    for (const kind of Object.keys(messages.actionCentre.kinds)) by[workGroupOf(kind)] += 1;
    expect(by.approve).toBe(13);
    expect(by.team).toBe(6);
    expect(by.checks).toBeGreaterThan(20);
  });

  it("an unknown kind goes to checks", () => {
    expect(workGroupOf("something_new")).toBe("checks");
    expect(workGroupOf("constructor")).toBe("checks");
  });

  it("leaves out items snoozed until later and keeps ones whose snooze has passed", () => {
    const later = item("task_overdue", { snoozed_until: "2026-12-25T00:00:00Z" });
    const passed = item("task_overdue", { snoozed_until: "2026-12-23T00:00:00Z" });
    expect(groupWork([later, passed], NOW).checks).toEqual([passed]);
    expect(workCount([later, passed], NOW)).toBe(1);
  });

  it("orders by severity, late, oldest, then id", () => {
    const list = [
      item("room_not_ready", { ref_id: "e" }),
      item("task_overdue", { ref_id: "d", due_at: "2026-12-25T12:00:00Z" }),
      item("room_not_ready", { ref_id: "f", due_at: "2026-12-01T12:00:00Z" }),
      item("task_overdue", { ref_id: "c", due_at: "2026-12-24T11:00:00Z" }),
      item("task_overdue", { ref_id: "b", due_at: "2026-12-23T11:00:00Z" }),
      item("room_not_ready", { ref_id: "a", severity: 1 }),
      item("room_not_ready", { ref_id: "0" }),
    ];
    // f began long ago but has no deadline, so it is not late.
    expect(groupWork(list, NOW).checks.map((i) => i.ref_id)).toEqual([
      ..."abc",
      "f",
      "d",
      "0",
      "e",
    ]);
  });

  it("workCount equals the three groups added together", () => {
    const list = Object.keys(messages.actionCentre.kinds).map((k) => item(k));
    const groups = groupWork(list, NOW);
    expect(WORK_GROUPS.reduce((sum, g) => sum + groups[g].length, 0)).toBe(list.length);
    expect(workCount(list, NOW)).toBe(list.length);
  });
});
