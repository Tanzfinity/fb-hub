import { describe, expect, it } from "vitest";
import {
  canManageDepartmentPage,
  canOpenDepartment,
  hasDepartmentPages,
  type DepartmentAccessSubject,
} from "./department-access";

const KITCHEN = { id: "d-kitchen", location_id: "loc-a" };
const BAR = { id: "d-bar", location_id: "loc-a" };
const SPA_B = { id: "d-spa", location_id: "loc-b" };
const GROUP = { id: "d-group", location_id: null };

function who(over: Partial<DepartmentAccessSubject> = {}): DepartmentAccessSubject {
  return {
    permissions: new Set(),
    departmentIds: new Set(),
    wholePropertyLocationIds: new Set(),
    managedDepartmentIds: new Set(),
    ...over,
  };
}

describe("canOpenDepartment (mirrors private.person_can_access_department)", () => {
  it("a team member opens only the department they are assigned to", () => {
    const chef = who({ departmentIds: new Set(["d-kitchen"]) });
    expect(canOpenDepartment(chef, KITCHEN)).toBe(true);
    expect(canOpenDepartment(chef, BAR)).toBe(false);
    expect(canOpenDepartment(chef, SPA_B)).toBe(false);
    expect(canOpenDepartment(chef, GROUP)).toBe(false);
  });

  it("an assignment with no department opens every department at that property only", () => {
    const gm = who({ wholePropertyLocationIds: new Set(["loc-a"]) });
    expect(canOpenDepartment(gm, KITCHEN)).toBe(true);
    expect(canOpenDepartment(gm, BAR)).toBe(true);
    expect(canOpenDepartment(gm, SPA_B)).toBe(false);
    expect(canOpenDepartment(gm, GROUP)).toBe(true);
  });

  it("the access-all permissions open every department", () => {
    for (const p of ["locations.access_all", "departments.access_all"]) {
      const owner = who({ permissions: new Set([p]) });
      expect(canOpenDepartment(owner, SPA_B), p).toBe(true);
      expect(canOpenDepartment(owner, GROUP), p).toBe(true);
    }
  });

  it("a role name or an unrelated permission opens nothing", () => {
    const x = who({ permissions: new Set(["staff.manage", "rota.manage", "org.manage"]) });
    expect(canOpenDepartment(x, KITCHEN)).toBe(false);
  });

  it("an archived department is never opened", () => {
    const owner = who({ permissions: new Set(["locations.access_all"]) });
    expect(canOpenDepartment(owner, { ...KITCHEN, archived_at: "2026-12-01T00:00:00Z" })).toBe(
      false,
    );
  });
});

describe("canManageDepartmentPage", () => {
  it("manage controls only for managed departments", () => {
    const lead = who({
      departmentIds: new Set(["d-kitchen", "d-bar"]),
      managedDepartmentIds: new Set(["d-kitchen"]),
    });
    expect(canManageDepartmentPage(lead, "d-kitchen")).toBe(true);
    expect(canManageDepartmentPage(lead, "d-bar")).toBe(false);
  });
});

describe("hasDepartmentPages", () => {
  it("false for someone with no department and no property-wide assignment", () => {
    expect(hasDepartmentPages(who())).toBe(false);
    expect(hasDepartmentPages(who({ departmentIds: new Set(["d"]) }))).toBe(true);
    expect(hasDepartmentPages(who({ permissions: new Set(["departments.access_all"]) }))).toBe(
      true,
    );
  });
});
