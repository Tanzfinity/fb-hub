import { describe, expect, it } from "vitest";
import { coverFrom, withPermissions } from "./department-cover";
import type { Workspace } from "./tenancy";

describe("coverFrom", () => {
  it("covers everything for people with access to every department", () => {
    const c = coverFrom({ everything: true });
    expect(c.covers("events", "a")).toBe(true);
    expect(c.worksIn("housekeeping", "a")).toBe(true);
  });

  it("covers whole-property people at those properties only", () => {
    const c = coverFrom({ whole: new Set(["a"]) });
    expect(c.covers("events", "a")).toBe(true);
    expect(c.covers("events", "b")).toBe(false);
    expect(c.covers("events", null)).toBe(true);
    expect(coverFrom({ whole: new Set() }).covers("events", null)).toBe(false);
  });

  it("keeps the kind and the property apart, and the no-department exception out of worksIn", () => {
    const c = coverFrom({
      rows: [
        { kind: "events", location_id: "a", department_absent: false },
        { kind: "housekeeping", location_id: "b", department_absent: true },
      ],
    });
    expect(c.covers("events", "a")).toBe(true);
    expect(c.covers("events", "b")).toBe(false);
    expect(c.covers("housekeeping", "a")).toBe(false);
    expect(c.covers("housekeeping", "b")).toBe(true);
    expect(c.worksIn("housekeeping", "b")).toBe(false);
    expect(c.worksIn("events", "a")).toBe(true);
  });

  it("covers nothing, and says so, when the check failed", () => {
    const c = coverFrom({ failed: true });
    expect(c.failed).toBe(true);
    expect(c.covers("events", null)).toBe(false);
  });
});

describe("withPermissions", () => {
  it("changes a copy, never the signed-in workspace", () => {
    const ws = { permissions: new Set(["events.manage"]) } as unknown as Workspace;
    const next = withPermissions(ws, { without: ["events.manage"], plus: ["events.view"] });
    expect([...next.permissions]).toEqual(["events.view"]);
    expect(ws.permissions.has("events.manage")).toBe(true);
  });
});
