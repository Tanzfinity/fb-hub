import { describe, expect, it } from "vitest";
import {
  limitsFrom,
  runsLicence,
  workspaceAt,
  workspaceCovers,
  type LimitRow,
} from "./department-limits";
import type { Workspace } from "./tenancy";

const row = (location_id: string, on: Partial<LimitRow> = {}): LimitRow => ({
  location_id,
  whole_business: false,
  whole_property: false,
  stock: false,
  maintenance: false,
  refusals: false,
  licences: false,
  rota_property: false,
  events: false,
  housekeeping: false,
  spa: false,
  ...on,
});
const ws = (...keys: string[]) => ({ permissions: new Set(keys) }) as unknown as Workspace;

describe("limitsFrom", () => {
  it("keeps the area and the property apart", () => {
    const l = limitsFrom({ rows: [row("a", { stock: true }), row("b", { refusals: true })] });
    expect(l.covers("stock", "a")).toBe(true);
    expect(l.covers("stock", "b")).toBe(false);
    expect(l.covers("refusals", null)).toBe(true);
    expect(l.covers("maintenance", null)).toBe(false);
    expect(l.wholeBusiness).toBe(false);
  });

  it("covers everything for people with access to all properties", () => {
    const l = limitsFrom({ everything: true });
    expect(l.covers("spa", "any")).toBe(true);
    expect(l.wholeBusiness).toBe(true);
  });

  it("covers nothing, and says so, when the check failed", () => {
    const l = limitsFrom({ failed: true });
    expect(l.failed).toBe(true);
    expect(l.covers("stock", null)).toBe(false);
    expect(l.wholeBusiness).toBe(false);
  });
});

describe("workspaceAt", () => {
  const limits = limitsFrom({ rows: [row("a", { stock: true }), row("b")] });

  it("drops only the permissions that do not count at the property", () => {
    const at = workspaceAt(ws("stock.manage", "maintenance.manage", "stock.count"), limits, "a");
    expect([...at.ws.permissions]).toEqual(["stock.manage", "stock.count"]);
    expect(at.limited("stock")).toBe(false);
    expect(at.limited("maintenance")).toBe(true);
  });

  it("does not call someone limited who never held the permission", () => {
    const at = workspaceAt(ws("stock.count"), limits, "b");
    expect(at.limited("stock")).toBe(false);
    expect([...at.ws.permissions]).toEqual(["stock.count"]);
  });

  it("removes them all when the check failed", () => {
    const at = workspaceAt(ws("stock.manage"), limitsFrom({ failed: true }), "a");
    expect(at.ws.permissions.size).toBe(0);
  });
});

describe("runsLicence", () => {
  it("gives business-wide licences to people who run a whole property only", () => {
    const manager = limitsFrom({ rows: [row("a", { licences: true })] });
    expect(runsLicence(manager, "a")).toBe(true);
    expect(runsLicence(manager, null)).toBe(false);
    const gm = limitsFrom({ rows: [row("a", { licences: true, whole_property: true })] });
    expect(runsLicence(gm, null)).toBe(true);
  });
});

describe("workspaceCovers", () => {
  const person = (o: { keys?: string[]; at?: string[]; kinds?: string[]; whole?: string[] }) =>
    ({
      permissions: new Set(o.keys ?? []),
      assignedLocationIds: new Set(o.at ?? ["a"]),
      departmentKinds: new Set(o.kinds ?? []),
      wholePropertyLocationIds: new Set(o.whole ?? []),
    }) as unknown as Workspace;

  it("answers for whole-property people without the database", () => {
    expect(workspaceCovers(person({ keys: ["locations.access_all"] }), "stock", "z")).toBe(true);
    const duty = person({ keys: ["departments.access_all"] });
    expect(workspaceCovers(duty, "whole_property", "a")).toBe(true);
    expect(workspaceCovers(duty, "whole_property", "b")).toBe(false);
    const inn = person({ at: ["a", "b"], whole: ["b"], kinds: ["foh"] });
    expect(workspaceCovers(inn, "whole_property", "a")).toBe(false);
    expect(workspaceCovers(inn, "whole_property", "b")).toBe(true);
    expect(workspaceCovers(inn, "maintenance", null)).toBe(true);
  });

  it("answers by the kind of department at someone's only property", () => {
    const kitchen = person({ kinds: ["kitchen"] });
    expect(workspaceCovers(kitchen, "stock", "a")).toBe(true);
    expect(workspaceCovers(kitchen, "refusals", "a")).toBe(false);
    expect(workspaceCovers(kitchen, "licences", null)).toBe(false);
    expect(workspaceCovers(person({ kinds: ["foh"] }), "refusals", "a")).toBe(true);
  });

  it("does not guess: a missing department or several properties need the database", () => {
    expect(workspaceCovers(person({ kinds: ["foh"] }), "stock", "a")).toBeNull();
    expect(workspaceCovers(person({ kinds: ["foh"] }), "maintenance", null)).toBeNull();
    expect(workspaceCovers(person({ at: ["a", "b"], kinds: ["bar"] }), "refusals", "b")).toBeNull();
    expect(workspaceCovers(person({ at: ["a", "b"], kinds: ["bar"] }), "refusals", null)).toBe(
      true,
    );
    expect(workspaceCovers(person({ kinds: ["events"] }), "events", "a")).toBeNull();
  });
});
