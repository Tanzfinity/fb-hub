import { describe, expect, it } from "vitest";
import { taskRowView } from "./row-view";

const now = Date.parse("2026-12-07T12:00:00Z");
const open = { status: "open", priority: "normal", due_at: null as string | null };

describe("taskRowView", () => {
  it("marks an open task past its due time as overdue, red, with how late", () => {
    const v = taskRowView({ ...open, due_at: "2026-12-05T10:00:00Z" }, now);
    expect(v.overdue).toBe(true);
    expect(v.tone).toBe("danger");
    expect(v.late).toEqual({ unit: "days", n: 2 });
  });

  it("does not call a done task overdue, and says it is done", () => {
    const v = taskRowView(
      { status: "done", priority: "urgent", due_at: "2026-12-01T10:00:00Z" },
      now,
    );
    expect(v.overdue).toBe(false);
    expect(v.late).toBeNull();
    expect(v.done).toBe(true);
    expect(v.tone).toBe("neutral");
  });

  it("treats a cancelled task as finished too", () => {
    expect(taskRowView({ ...open, status: "cancelled" }, now).done).toBe(true);
  });

  it("gives urgent the solid critical pill and a red row", () => {
    const v = taskRowView({ ...open, priority: "urgent" }, now);
    expect(v.pill).toBe("critical");
    expect(v.tone).toBe("danger");
  });

  it("maps the other priorities to word pills", () => {
    expect(taskRowView({ ...open, priority: "high" }, now)).toMatchObject({
      pill: "warning",
      tone: "warning",
    });
    expect(taskRowView({ ...open, priority: "normal" }, now)).toMatchObject({
      pill: "info",
      tone: "accent",
    });
    expect(taskRowView({ ...open, priority: "low" }, now)).toMatchObject({
      pill: "neutral",
      tone: "accent",
    });
  });

  it("is not overdue when the due time is still ahead", () => {
    const v = taskRowView({ ...open, due_at: "2026-12-07T13:00:00Z" }, now);
    expect(v.overdue).toBe(false);
    expect(v.late).toBeNull();
  });
});
