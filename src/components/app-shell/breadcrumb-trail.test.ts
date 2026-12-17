import { describe, expect, it } from "vitest";
import { trailFor } from "./breadcrumb-trail";
import { buildNavFixture, NAV_FIXTURES } from "./test-nav-model";

const owner = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"]);
const labels = (list: { label: string }[]) => list.map((c) => c.label);

describe("trailFor", () => {
  it("leads from an event's sheet back to Events", () => {
    const trail = trailFor(owner, "/app/x/events/abc/sheet");
    expect(labels(trail)).toEqual(["events"]); // the fixture's labels are message keys
    const events = owner.entries.find((e) => e.key === "events");
    expect(events && events.kind !== "soon" ? trail[0].href === events.home.href : false).toBe(
      true,
    );
  });

  it("names the area and then the section when they differ", () => {
    expect(labels(trailFor(owner, "/app/x/tasks/t1"))).toEqual(["Operations", "tasks"]);
  });

  it("does not repeat an area named after its one page", () => {
    expect(labels(trailFor(owner, "/app/x/maintenance/job-1"))).toEqual([
      "Maintenance & Facilities",
    ]);
  });

  it("shows no trail on an area's first page or a section's own page", () => {
    expect(trailFor(owner, "/app/x/events")).toEqual([]);
    expect(trailFor(owner, "/app/x/maintenance")).toEqual([]);
    expect(trailFor(owner, "/app/x/areas/events")).toEqual([]);
  });

  it("shows no trail outside the menu", () => {
    expect(trailFor(owner, "/app/x/nowhere/1")).toEqual([]);
  });

  it("leaves Settings and Help to their own menus", () => {
    expect(trailFor(owner, "/app/x/settings/roles/r1")).toEqual([]);
    expect(trailFor(owner, "/app/x/settings/locations/l1")).toEqual([]);
  });
});
