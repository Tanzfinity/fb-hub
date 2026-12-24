import { describe, expect, it } from "vitest";
import { workRows } from "./rows";

const item = (kind: string, ref_id: string) => ({
  kind,
  ref_id,
  title: "x",
  detail: "",
  link: "/",
  severity: 2,
  due_at: null,
  snoozed_until: null,
});
const leave = {
  id: "l1",
  membershipId: "m1",
  kind: "other",
  typeName: "Time off in lieu",
  startsOn: "2026-12-29",
  endsOn: "2026-12-29",
  note: null,
};

describe("workRows", () => {
  it("joins a leave item to its request, and leaves the rest to be opened", () => {
    const rows = workRows(
      [item("leave_pending", "l1"), item("leave_pending", "l2"), item("sop_review", "l1")],
      [leave],
    );
    expect(rows.map((r) => r.leave?.id ?? null)).toEqual(["l1", null, null]);
  });
});
