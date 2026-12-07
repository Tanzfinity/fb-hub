import { describe, expect, it } from "vitest";
import {
  actionRowView,
  areaOf,
  countByArea,
  filterActionItems,
  hoursOpen,
  type ActionItem,
} from "./action-centre";

const NOW = Date.parse("2026-12-04T12:00:00Z");
const item = (o: Partial<ActionItem>): ActionItem => ({
  kind: "task_overdue",
  base_severity: 2,
  severity: 2,
  escalated: false,
  title: "T",
  detail: "",
  due_at: null,
  link: "/tasks",
  ref_id: Math.random().toString(36),
  location_id: null,
  owner_id: null,
  owner_name: null,
  snoozed_until: null,
  snooze_note: null,
  ...o,
});

describe("Action Centre filters", () => {
  it("groups kinds into areas", () => {
    expect(areaOf("temperature_missing")).toBe("food_safety");
    expect(areaOf("clock_in_missing")).toBe("rota");
    expect(areaOf("incident_open")).toBe("work");
    expect(areaOf("sop_review")).toBe("people");
    expect(areaOf("something_new")).toBe("work");
  });

  it("keeps items without a property when filtering by property", () => {
    const items = [
      item({ location_id: "a" }),
      item({ location_id: "b" }),
      item({ location_id: null }),
    ];
    const { open } = filterActionItems(items, { locationId: "a" }, NOW);
    expect(open.map((i) => i.location_id)).toEqual(["a", null]);
  });

  it("splits snoozed items out and filters by area and owner", () => {
    const items = [
      item({ kind: "leave_pending", owner_id: "me" }),
      item({ kind: "leave_pending", snoozed_until: "2026-12-04T13:00:00Z" }),
      item({ kind: "leave_pending", snoozed_until: "2026-12-04T11:00:00Z" }),
      item({ kind: "task_overdue", owner_id: "me" }),
    ];
    const rota = filterActionItems(items, { area: "rota" }, NOW);
    expect(rota.open).toHaveLength(2);
    expect(rota.snoozed).toHaveLength(1);
    expect(filterActionItems(items, { ownerId: "me" }, NOW).open).toHaveLength(2);
    expect(countByArea(items, NOW)).toEqual({ food_safety: 0, rota: 2, work: 1, people: 0 });
  });

  it("counts whole hours open", () => {
    expect(hoursOpen("2026-12-04T06:30:00Z", NOW)).toBe(5);
    expect(hoursOpen("2026-12-05T06:30:00Z", NOW)).toBe(0);
    expect(hoursOpen(null, NOW)).toBe(0);
  });
});

describe("actionRowView", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const H = 3_600_000;
  it("critical items are a red row with the solid Critical pill", () => {
    expect(actionRowView({ severity: 1, due_at: null }, now)).toEqual({
      tone: "danger",
      pill: "critical",
      late: null,
    });
  });
  it("an overdue item is red and says how late, whatever its priority", () => {
    const v = actionRowView({ severity: 3, due_at: new Date(now - 3 * H).toISOString() }, now);
    expect(v.tone).toBe("danger");
    expect(v.pill).toBe("neutral");
    expect(v.late).toEqual({ unit: "hours", n: 3 });
  });
  it("important items not yet due are amber; the rest are the accent", () => {
    const later = new Date(now + H).toISOString();
    expect(actionRowView({ severity: 2, due_at: later }, now)).toMatchObject({
      tone: "warning",
      pill: "warning",
      late: null,
    });
    expect(actionRowView({ severity: 3, due_at: later }, now)).toMatchObject({
      tone: "accent",
      pill: "neutral",
    });
  });
});
