import { describe, expect, it } from "vitest";
import type { ActionItem } from "@/core/action-centre";
import { areaNeedsYou } from "./needs-you";

const item = (over: Partial<ActionItem>): ActionItem => ({
  kind: "leave_pending",
  base_severity: 2,
  severity: 2,
  escalated: false,
  title: "Item",
  detail: "",
  due_at: null,
  link: "/x",
  ref_id: Math.random().toString(36),
  location_id: null,
  owner_id: null,
  owner_name: null,
  snoozed_until: null,
  snooze_note: null,
  ...over,
});

describe("areaNeedsYou", () => {
  it("keeps only the area's own kinds, in the given order", () => {
    const a = item({ kind: "leave_pending", title: "a" });
    const b = item({ kind: "maintenance_overdue", title: "b" });
    const c = item({ kind: "swap_pending", title: "c" });
    expect(areaNeedsYou([a, b, c], "people").map((i) => i.title)).toEqual(["a", "c"]);
  });

  it("leaves out snoozed items", () => {
    const a = item({ snoozed_until: "2099-01-01T00:00:00Z" });
    expect(areaNeedsYou([a], "people")).toEqual([]);
  });

  it("keeps items at this property or with no property, as the Attention card does", () => {
    const here = item({ title: "here", location_id: "L1" });
    const there = item({ title: "there", location_id: "L2" });
    const none = item({ title: "none" });
    expect(areaNeedsYou([here, there, none], "people", "L1").map((i) => i.title)).toEqual([
      "here",
      "none",
    ]);
    expect(areaNeedsYou([here, there, none], "people")).toHaveLength(3);
  });
});
