import { describe, expect, it } from "vitest";
import type { ActionItem } from "@/core/action-centre";
import { itemsForArea } from "./needs-you";

const NOW = Date.parse("2026-12-12T12:00:00Z");

function row(kind: string, over: Partial<ActionItem> = {}): ActionItem {
  return {
    kind,
    base_severity: 3,
    severity: 3,
    escalated: false,
    title: `${kind} title`,
    detail: `${kind} detail`,
    due_at: null,
    link: `/app/x/${kind}`,
    ref_id: kind,
    location_id: null,
    owner_id: null,
    owner_name: null,
    snoozed_until: null,
    snooze_note: null,
    ...over,
  };
}

describe("itemsForArea", () => {
  it("maps each source to its area", () => {
    const rows = [
      row("maintenance_urgent"),
      row("leave_pending"),
      row("allergen_unapproved"),
      row("reg_licence_due"),
      row("task_overdue"),
      row("briefing_unread"),
    ];
    expect(itemsForArea(rows, "safety", NOW).map((i) => i.title)).toEqual([
      "maintenance_urgent title",
    ]);
    expect(itemsForArea(rows, "people", NOW).map((i) => i.title)).toEqual(["leave_pending title"]);
    expect(itemsForArea(rows, "fnb", NOW).map((i) => i.title)).toEqual([
      "allergen_unapproved title",
    ]);
    expect(itemsForArea(rows, "regulatory", NOW).map((i) => i.title)).toEqual([
      "reg_licence_due title",
    ]);
    expect(itemsForArea(rows, "operations", NOW).map((i) => i.title)).toEqual([
      "task_overdue title",
    ]);
    expect(itemsForArea(rows, "briefing", NOW).map((i) => i.title)).toEqual([
      "briefing_unread title",
    ]);
    expect(itemsForArea(rows, "safety", NOW)[0]).toEqual({
      title: "maintenance_urgent title",
      detail: "maintenance_urgent detail",
      href: "/app/x/maintenance_urgent",
      urgent: false,
    });
  });

  it("urgent/overdue first, at most 4", () => {
    const rows = [
      row("checklist_overdue", { ref_id: "a", title: "a" }),
      row("checklist_overdue", { ref_id: "b", title: "b" }),
      row("checklist_overdue", { ref_id: "c", title: "c", severity: 1 }),
      row("checklist_overdue", { ref_id: "d", title: "d" }),
      row("checklist_overdue", {
        ref_id: "e",
        title: "e",
        due_at: "2026-12-12T09:00:00Z",
      }),
      row("checklist_overdue", { ref_id: "f", title: "f", snoozed_until: "2026-12-13T09:00:00Z" }),
    ];
    const items = itemsForArea(rows, "safety", NOW);
    expect(items).toHaveLength(4);
    expect(items.slice(0, 2).map((i) => [i.title, i.urgent])).toEqual([
      ["c", true],
      ["e", true],
    ]);
    expect(items.map((i) => i.title)).not.toContain("f");
  });

  it("an area with nothing returns []", () => {
    expect(itemsForArea([row("task_overdue")], "rooms", NOW)).toEqual([]);
    expect(itemsForArea([], "people", NOW)).toEqual([]);
  });
});

describe("needsYouByArea", () => {
  it("groups every area's items in one pass and counts the open and urgent ones", async () => {
    const { needsYouByArea } = await import("./needs-you");
    const rows = [
      row("leave_pending"),
      row("checklist_overdue", { ref_id: "a", severity: 1 }),
      row("checklist_overdue", { ref_id: "b" }),
      row("allergen_unapproved", { snoozed_until: "2026-12-13T09:00:00Z" }),
      row("unknown_kind"),
    ];
    const r = needsYouByArea(rows, NOW);
    expect(r.areas.people).toHaveLength(1);
    expect(r.areas.safety.map((i) => i.urgent)).toEqual([true, false]);
    expect(r.areas.fnb).toEqual([]);
    expect(r.areas.regulatory).toEqual([]);
    expect(r.total).toBe(3);
    expect(r.urgent).toBe(1);
  });
});
