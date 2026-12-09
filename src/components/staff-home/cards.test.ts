import { describe, expect, it } from "vitest";
import { layoutFor } from "@/core/workspace-prefs-core";
import { staffCards, STAFF_CARD_KEYS } from "./cards";

const who = (modules: string[], perms: string[] = []) => ({
  enabledModules: new Set(modules),
  permissions: new Set(perms),
});
const keys = (m: string[], p: string[] = []) => staffCards(who(m, p)).map((c) => c.key);

describe("staff home cards", () => {
  it("core only: just what is waiting for them", () => {
    expect(keys([])).toEqual(["waiting"]);
  });

  it("each card needs its module", () => {
    expect(keys(["rota"])).toEqual(["next_shifts", "my_requests", "waiting"]);
    expect(keys(["briefings", "tasks", "sop_library", "daily_operations"])).toEqual([
      "briefings",
      "my_tasks",
      "checks",
      "procedures",
      "waiting",
    ]);
  });

  it("clocking and reporting an issue also need their permission", () => {
    expect(keys(["time_attendance", "incidents"])).toEqual(["my_reports", "waiting"]);
    expect(keys(["time_attendance", "incidents"], ["time.clock", "incidents.report"])).toEqual([
      "report_issue",
      "clock",
      "my_reports",
      "waiting",
    ]);
  });

  it("a permission without its module shows nothing", () => {
    expect(keys([], ["time.clock", "incidents.report", "rota.view"])).toEqual(["waiting"]);
  });

  it("a saved layout cannot bring back a card the person is not allowed", () => {
    const allowed = staffCards(who(["tasks"]));
    const shown = layoutFor(
      allowed,
      { doc: null, mandatoryKeys: [], source: null },
      { order: ["clock", "next_shifts", "my_tasks"], hidden: [] },
    );
    expect(shown.map((c) => c.key)).toEqual(["my_tasks", "waiting"]);
  });

  it("every module on and every permission held: every card, in the default order", () => {
    const all = keys(
      [
        "incidents",
        "time_attendance",
        "rota",
        "briefings",
        "tasks",
        "daily_operations",
        "sop_library",
      ],
      ["incidents.report", "time.clock"],
    );
    expect(all).toEqual([...STAFF_CARD_KEYS]);
  });
});
