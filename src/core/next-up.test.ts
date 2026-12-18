import { describe, expect, it } from "vitest";
import { dueNext, newestOpen, todayOrder } from "./next-up";

type Row = {
  template_id: string;
  template_name: string;
  location_id: string;
  due_time: string | null;
  run_status: string | null;
  is_overdue: boolean;
};
const row = (over: Partial<Row>): Row => ({
  template_id: "t",
  template_name: "Checklist",
  location_id: "l",
  due_time: null,
  run_status: null,
  is_overdue: false,
  ...over,
});

describe("dueNext", () => {
  it("leaves out completed checklists", () => {
    const out = dueNext([
      row({ template_id: "a", run_status: "completed" }),
      row({ template_id: "b" }),
    ]);
    expect(out.map((r) => r.template_id)).toEqual(["b"]);
  });

  it("puts overdue first, then the earliest due time, then no due time", () => {
    const out = dueNext([
      row({ template_id: "none" }),
      row({ template_id: "late", due_time: "18:00:00" }),
      row({ template_id: "early", due_time: "09:00:00" }),
      row({ template_id: "overdue", due_time: "20:00:00", is_overdue: true }),
    ]);
    expect(out.map((r) => r.template_id)).toEqual(["overdue", "early", "late", "none"]);
  });

  it("orders ties by name", () => {
    const out = dueNext([
      row({ template_id: "b", template_name: "Closing", due_time: "09:00:00" }),
      row({ template_id: "a", template_name: "Bar open", due_time: "09:00:00" }),
    ]);
    expect(out.map((r) => r.template_id)).toEqual(["a", "b"]);
  });
});

describe("newestOpen", () => {
  it("keeps unresolved issues, newest first", () => {
    const out = newestOpen([
      { id: "old", status: "open", reported_at: "2026-12-10T10:00:00Z" },
      { id: "done", status: "resolved", reported_at: "2026-12-13T10:00:00Z" },
      { id: "new", status: "investigating", reported_at: "2026-12-12T10:00:00Z" },
    ]);
    expect(out.map((i) => i.id)).toEqual(["new", "old"]);
  });
});

describe("todayOrder (Checklists tab, 18/12/2026)", () => {
  it("to do in dueNext order, then the finished ones by name", () => {
    const out = todayOrder([
      row({ template_id: "zdone", template_name: "Z", run_status: "completed" }),
      row({ template_id: "late", template_name: "L", due_time: "18:00:00" }),
      row({ template_id: "adone", template_name: "A", run_status: "completed" }),
      row({ template_id: "over", template_name: "O", due_time: "20:00:00", is_overdue: true }),
    ]);
    expect(out.map((r) => r.template_id)).toEqual(["over", "late", "adone", "zdone"]);
  });
});
