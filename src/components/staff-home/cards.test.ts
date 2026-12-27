import { describe, expect, it } from "vitest";
import { layoutFor, type LayoutDoc } from "@/core/workspace-prefs-core";
import { staffCards, STAFF_CARD_KEYS, staffDefaultLayout } from "./cards";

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
    expect(keys(["rota"])).toEqual([
      "today_shift",
      "quick",
      "waiting",
      "next_shifts",
      "my_requests",
    ]);
    expect(keys(["briefings", "tasks", "sop_library", "daily_operations"])).toEqual([
      "to_do",
      "briefings",
      "quick",
      "waiting",
      "my_tasks",
      "checks",
      "procedures",
    ]);
  });

  it("the to-do list needs checklists or tasks", () => {
    expect(keys(["tasks"])).toContain("to_do");
    expect(keys(["daily_operations"])).toContain("to_do");
    expect(keys(["briefings"])).not.toContain("to_do");
  });

  it("quick buttons show when any one of them is allowed", () => {
    expect(keys(["incidents"])).not.toContain("quick");
    expect(keys(["incidents"], ["incidents.report"])).toContain("quick");
    expect(keys(["sop_library"])).toContain("quick");
    expect(keys(["rota"])).toContain("quick");
    expect(keys(["finance"])).not.toContain("quick");
    expect(keys(["finance"], ["finance.count_till"])).toContain("quick");
  });

  it("clocking and reporting an issue also need their permission", () => {
    expect(keys(["time_attendance", "incidents"])).toEqual(["waiting", "my_reports"]);
    expect(keys(["time_attendance", "incidents"], ["time.clock", "incidents.report"])).toEqual([
      "quick",
      "waiting",
      "report_issue",
      "clock",
      "my_reports",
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
    expect(shown.map((c) => c.key)).toEqual(
      ["my_tasks", "to_do", "quick", "waiting"].filter((k) => allowed.some((c) => c.key === k)),
    );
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

describe("staff home default layout (phone app, 18/12/2026)", () => {
  const full = staffCards(
    who(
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
    ),
  );
  const none = { doc: null as LayoutDoc | null, mandatoryKeys: [], source: null };

  it("shows only today's shift, the to-do list, the briefing, quick buttons and what is waiting", () => {
    const shown = layoutFor(full, staffDefaultLayout(full, none), null);
    expect(shown.map((c) => c.key)).toEqual([
      "today_shift",
      "to_do",
      "briefings",
      "quick",
      "waiting",
    ]);
  });

  it("the other cards stay available to add back", () => {
    const doc = staffDefaultLayout(full, none).doc;
    expect(doc?.hidden).toContain("my_requests");
    expect(doc?.hidden).not.toContain("today_shift");
  });

  it("keeps the clock card when there is no rota to put it in today's shift", () => {
    const allowed = staffCards(who(["time_attendance"], ["time.clock"]));
    const shown = layoutFor(allowed, staffDefaultLayout(allowed, none), null);
    expect(shown.map((c) => c.key)).toEqual(["waiting", "clock"]);
  });

  it("a business template wins over the default", () => {
    const template = {
      doc: { order: ["clock"], hidden: [] },
      mandatoryKeys: [],
      source: "organisation" as const,
    };
    expect(staffDefaultLayout(full, template)).toBe(template);
  });
});
