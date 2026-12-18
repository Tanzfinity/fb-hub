import { describe, expect, it } from "vitest";
import { newItemsFor } from "./new-menu-items";

const base = "/app/x";
const all = [
  "tasks",
  "incidents",
  "maintenance",
  "rota",
  "food_safety",
  "stock",
  "handovers",
  "briefings",
  "events",
];
const everyPerm = [
  "incidents.report",
  "maintenance.report",
  "food_safety.record",
  "stock.count",
  "handovers.write",
  "briefings.publish",
  "events.manage",
];
const build = (modules: string[], perms: string[]) =>
  newItemsFor({ modules: new Set(modules), can: (p) => perms.includes(p), base });
const keys = (list: { key: string }[]) => list.map((i) => i.key);

describe("newItemsFor", () => {
  it("lists every item, in order, for someone with every module and permission", () => {
    expect(keys(build(all, everyPerm))).toEqual([
      "task",
      "issue",
      "fault",
      "leave",
      "temperature",
      "waste",
      "handover",
      "briefing",
      "event",
    ]);
  });

  it("opens the existing forms", () => {
    const href = Object.fromEntries(build(all, everyPerm).map((i) => [i.key, i.href]));
    expect(href).toEqual({
      task: "/app/x/tasks?new=task#new-task",
      issue: "/app/x/issues/new",
      fault: "/app/x/maintenance/new",
      leave: "/app/x/requests?new=leave#leave",
      temperature: "/app/x/food-safety",
      waste: "/app/x/stock/waste",
      handover: "/app/x/handovers/new",
      briefing: "/app/x/briefings/new",
      event: "/app/x/events/new",
    });
  });

  it("gives a frontline person without maintenance no Report a fault", () => {
    const list = build(["tasks", "incidents", "rota"], ["incidents.report", "maintenance.report"]);
    expect(keys(list)).toEqual(["task", "issue", "leave"]);
  });

  it("needs the permission as well as the module", () => {
    expect(keys(build(all, []))).toEqual(["task", "leave"]);
  });

  it("offers no Event when Events is off", () => {
    expect(
      keys(
        build(
          all.filter((m) => m !== "events"),
          everyPerm,
        ),
      ),
    ).not.toContain("event");
  });

  it("offers waste to kitchen staff (stock.count) and stock managers when Stock is on", () => {
    expect(keys(build(["stock"], ["stock.count"]))).toContain("waste");
    expect(keys(build(["stock"], ["stock.manage"]))).toContain("waste");
    expect(keys(build(["stock"], []))).not.toContain("waste");
    expect(keys(build([], ["stock.count"]))).not.toContain("waste");
  });
});
