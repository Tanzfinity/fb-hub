import { describe, expect, it } from "vitest";
import { testNavModel as model } from "@/components/app-shell/test-nav-model";
import { areaCards, areaSections, areaSurface, navAreaOf } from "./plan";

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
    ["event_numbers_due", "fnb"],
    ["leave_pending", "people"],
    ["timesheets_to_approve", "people"],
    ["certificate_expiring", "people"],
    ["temperature_missing", "safety"],
    ["haccp_review_due", "safety"],
    ["supplier_document_expiring", "safety"],
    ["audit_due", "safety"],
    ["maintenance_overdue", "maintenance"],
    ["briefing_unread", "briefing"],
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

  it("offers Needs attention and the section tiles", () => {
    expect(areaCards().map((c) => c.key)).toEqual(["attention", "sections"]);
  });

  it("Intelligence with one section still gets its dashboard, with that section's tile", () => {
    const intel = area("intelligence");
    expect(intel.home.href).toBe("/app/x/areas/intelligence");
    expect(areaSections(intel).map((s) => s.href)).toEqual(["/app/x/reports"]);
  });
});
