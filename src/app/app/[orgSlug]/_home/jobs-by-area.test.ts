import { describe, expect, it } from "vitest";
import type { MenuKey } from "@/components/app-shell/menu-map";
import { workCount } from "@/core/my-work";
import messages from "@/messages/en-GB.json";
import { jobsByArea } from "./jobs-by-area";

const now = Date.parse("2026-12-23T18:00:00Z");
const ALL: MenuKey[] = [
  "operations",
  "fnb",
  "events",
  "rooms",
  "spa",
  "people",
  "finance",
  "safety",
  "reports",
];
const item = (kind: string, snoozed_until: string | null = null) =>
  ({ kind, snoozed_until, severity: 2, due_at: null, escalated: false }) as never;
const sum = (rows: { count: number }[]) => rows.reduce((n, r) => n + r.count, 0);

const ACTION_KINDS = Object.keys(messages.actionCentre.kinds);

describe("jobs by area", () => {
  it("adds up to the My work total for a person with every menu, whatever the kinds", () => {
    const items = [...ACTION_KINDS].map((k) => item(k));
    const rows = jobsByArea(items, ALL, now);
    expect(sum(rows)).toBe(workCount(items, now));
    expect(rows.some((r) => r.menu === "other")).toBe(false);
  });

  it("lists every menu in menu order, with zero where nothing is open (Finance and Reports hold no work)", () => {
    const rows = jobsByArea([item("leave_pending")], ALL, now);
    expect(rows.map((r) => r.menu)).toEqual(ALL.filter((m) => m !== "finance" && m !== "reports"));
    expect(rows.find((r) => r.menu === "people")?.count).toBe(1);
    expect(rows.find((r) => r.menu === "spa")?.count).toBe(0);
  });

  it("puts event work under Events", () => {
    const rows = jobsByArea([item("event_numbers_due"), item("event_task_mine")], ALL, now);
    expect(rows.find((r) => r.menu === "events")?.count).toBe(2);
    expect(rows.find((r) => r.menu === "fnb")?.count).toBe(0);
  });

  it("still counts work in a menu the person does not have, under Other", () => {
    expect(jobsByArea([item("spa_clash"), item("leave_pending")], ["people"], now)).toEqual([
      { menu: "people", count: 1 },
      { menu: "other", count: 1 },
    ]);
  });

  it("leaves out snoozed work until the snooze ends, like the red number", () => {
    const items = [
      item("leave_pending", "2026-12-24T09:00:00Z"),
      item("leave_pending", "2026-12-23T09:00:00Z"),
    ];
    expect(sum(jobsByArea(items, ALL, now))).toBe(1);
  });
});
