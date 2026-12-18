import { describe, expect, it } from "vitest";
import { testNavModel as model } from "@/components/app-shell/test-nav-model";
import {
  ALWAYS_WIDE,
  areaCards,
  areaColourClass,
  areaSections,
  areaSurface,
  navAreaOf,
  parseNavArea,
} from "./plan";

const area = (key: string, m = model) => {
  const e = m.entries.find((x) => x.key === key);
  if (!e || e.kind === "soon") throw new Error(`fixture: no ${key} area`);
  return e;
};

describe("navAreaOf: Action Centre kinds on area dashboards (owner, 11/12/2026)", () => {
  it.each([
    ["checklist_overdue", "operations"],
    ["task_overdue", "operations"],
    ["handover_unacknowledged", "operations"],
    ["incident_open", "operations"],
    ["sop_acknowledgement", "operations"],
    ["allergen_unapproved", "fnb"],
    ["stock_low", "fnb"],
    ["stocktake_open", "fnb"],
    ["dish_gp_below_target", "fnb"],
    ["event_numbers_due", "fnb"],
    ["prep_open", "fnb"],
    ["refusal_review", "fnb"],
    ["leave_pending", "people"],
    ["timesheets_to_approve", "people"],
    ["certificate_expiring", "people"],
    ["temperature_missing", "safety"],
    ["haccp_review_due", "safety"],
    ["supplier_document_expiring", "safety"],
    ["audit_due", "safety"],
    ["reg_assessment", "safety"],
    ["reg_licence_due", "safety"],
    ["mlaw_drill_due", "safety"],
    ["maintenance_overdue", "maintenance"],
    ["briefing_unread", "briefing"],
    ["room_not_ready", "rooms"],
    ["room_out_of_order", "rooms"],
    ["lost_item_due", "rooms"],
  ])("%s belongs to %s", (kind, key) => {
    expect(navAreaOf(kind)).toBe(key);
  });

  it("puts a kind it does not know under Operations", () => {
    expect(navAreaOf("something_new")).toBe("operations");
  });
});

describe("area dashboard plan", () => {
  it("keeps preferences per area", () => {
    expect(areaSurface("fnb")).toBe("page:area/fnb");
  });

  it("lists the area's sections without the dashboard itself, in menu order", () => {
    const people = area("people");
    if (people.kind !== "group") throw new Error("fixture: People is a group");
    expect(areaSections(people)).toEqual(people.items);
    expect(areaSections(people).some((s) => s.href.includes("/areas/"))).toBe(false);
  });

  const all = () => true;
  const keysOf = (
    a: Parameters<typeof areaCards>[0],
    open: (k: string) => boolean = all,
    figures = true,
  ) => areaCards(a, { overviewCard: open, figures }).map((c) => c.key);

  it("orders Needs attention, key figures, sections, then the area's Overview cards", () => {
    expect(keysOf("operations")).toEqual([
      "attention",
      "figures",
      "sections",
      "plan",
      "today_glance",
    ]);
    expect(keysOf("fnb")).toEqual([
      "attention",
      "figures",
      "sections",
      "covers_forecast",
      "calendar",
    ]);
    expect(keysOf("people")).toEqual(["attention", "figures", "sections", "calendar"]);
    expect(keysOf("finance")).toEqual(["attention", "figures", "sections"]);
    expect(keysOf("safety")).toEqual([
      "attention",
      "figures",
      "sections",
      "food_safety",
      "checks_week",
      "health_areas",
    ]);
  });

  it("Briefing: Needs attention, its sections, today at a glance, today's plan and the Assistant", () => {
    // No key figures of its own yet: briefings have no figure loader, and none is added here.
    expect(keysOf("briefing")).toEqual([
      "attention",
      "sections",
      "today_glance",
      "plan",
      "assistant",
    ]);
  });

  it("Intelligence: health, health by area, reports and the Assistant, room for more later", () => {
    // No Action Centre items belong to Intelligence and its health card is the figure, so it
    // has neither Needs attention nor a figures row.
    expect(keysOf("intelligence")).toEqual([
      "sections",
      "health",
      "health_areas",
      "reports",
      "assistant",
    ]);
  });

  it("drops Overview cards the person may not see, and the figures when none are open", () => {
    const onlyCalendar = (k: string) => k === "calendar";
    expect(keysOf("fnb", onlyCalendar, false)).toEqual(["attention", "sections", "calendar"]);
    expect(keysOf("intelligence", () => false)).toEqual(["sections", "reports"]);
  });

  it("the Assistant card is always full width (it is drawn for a whole row)", () => {
    expect(ALWAYS_WIDE).toContain("assistant");
  });

  it("areas without a figures row never offer it", () => {
    expect(keysOf("briefing", () => false)).toEqual(["attention", "sections"]);
  });

  it("Intelligence with one section still gets its dashboard, with that section's tile", () => {
    const intel = area("intelligence");
    expect(intel.home.href).toBe("/app/x/areas/intelligence");
    expect(areaSections(intel).map((s) => s.href)).toEqual(["/app/x/reports"]);
  });
});

describe("parseNavArea: the Action Centre's ?nav= filter from an area dashboard", () => {
  it("accepts areas that can have a dashboard", () => {
    expect(parseNavArea("safety")).toBe("safety");
    expect(parseNavArea("fnb")).toBe("fnb");
    expect(parseNavArea("operations")).toBe("operations");
  });
  it("ignores anything else (unknown, Soon areas, arrays, missing)", () => {
    expect(parseNavArea("nope")).toBeNull();
    expect(parseNavArea("guests")).toBeNull();
    expect(parseNavArea("briefing")).toBe("briefing");
    expect(parseNavArea(["safety"])).toBeNull();
    expect(parseNavArea(undefined)).toBeNull();
  });
});

describe("areaColourClass: each area dashboard in its own header colour (design rollout Task 4)", () => {
  it.each([
    ["operations", "area-operations"],
    ["fnb", "area-fnb"],
    ["rooms", "area-rooms"],
    ["people", "area-people"],
    ["finance", "area-finance"],
    ["safety", "area-safety"],
    // Maintenance sits under Safety in the header; Intelligence is the Reports area.
    ["maintenance", "area-safety"],
    ["intelligence", "area-reports"],
    ["briefing", "area-briefing"],
  ] as const)("%s → %s", (key, cls) => {
    expect(areaColourClass(key)).toBe(cls);
  });
});
