import { describe, expect, it } from "vitest";
import {
  canManageDepartmentPage,
  canOpenDepartment,
  hasDepartmentPages,
  invitablePlaces,
  hrCovers,
  reachesPerson,
  sharesPlace,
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

describe("invitablePlaces (mirrors the invitation policies)", () => {
  const sites = [{ id: "l1" }, { id: "l2" }];
  const depts = [
    { id: "d-bar", location_id: "l1" },
    { id: "d-kitchen", location_id: "l1" },
    { id: "d-other", location_id: "l2" },
    { id: "d-group", location_id: null },
  ];
  const ids = (p: ReturnType<typeof invitablePlaces>) => [
    p.anywhere,
    p.locations.map((l) => l.id),
    p.departments.map((d) => d.id),
  ];

  it("everywhere, or no property at all, with access to all properties", () => {
    const owner = who({ permissions: new Set(["locations.access_all"]) });
    expect(ids(invitablePlaces(owner, [], sites, depts))).toEqual([
      true,
      ["l1", "l2"],
      ["d-bar", "d-kitchen", "d-other", "d-group"],
    ]);
  });

  it("their own property for a manager with all departments, also when placed in one of them", () => {
    const gm = who({
      permissions: new Set(["departments.access_all"]),
      departmentIds: new Set(["d-bar"]),
    });
    expect(ids(invitablePlaces(gm, ["l1"], sites, depts))).toEqual([
      false,
      ["l1"],
      ["d-bar", "d-kitchen"],
    ]);
  });

  it("only their own department for a department lead, and nothing without a place of work", () => {
    const lead = who({ departmentIds: new Set(["d-bar"]) });
    expect(ids(invitablePlaces(lead, ["l1"], sites, depts))).toEqual([false, ["l1"], ["d-bar"]]);
    expect(ids(invitablePlaces(who(), [], sites, depts))).toEqual([false, [], []]);
  });
});

describe("hrCovers (mirrors private.rls_hr_people)", () => {
  const at = (location_id: string, department_id: string | null, added_from_elsewhere = false) => ({
    location_id,
    department_id,
    added_from_elsewhere,
  });

  it("everyone at the property, whatever the department, and nobody at another", () => {
    const hr = who({ departmentIds: new Set(["d-office"]) });
    expect(hrCovers(hr, ["l1"], [at("l1", "d-kitchen")])).toBe(true);
    expect(hrCovers(hr, ["l1"], [at("l2", "d-kitchen")])).toBe(false);
    expect(hrCovers(hr, ["l1"], [])).toBe(false);
  });

  it("not somebody lent from another property", () => {
    const lent = [at("l1", null), at("l2", "d-bar", true)];
    expect(hrCovers(who(), ["l2"], lent)).toBe(false);
    expect(hrCovers(who(), ["l1"], lent)).toBe(true);
    expect(hrCovers(who(), ["l2"], [at("l2", null, true)])).toBe(true);
  });

  it("everyone for access to all properties", () => {
    expect(hrCovers(who({ permissions: new Set(["locations.access_all"]) }), [], [])).toBe(true);
  });
});

describe("reachesPerson (mirrors private.rls_manageable_members)", () => {
  const at = (location_id: string, department_id: string | null, added_from_elsewhere = false) => ({
    location_id,
    department_id,
    added_from_elsewhere,
  });
  const bar = who({ departmentIds: new Set(["d-bar"]) });

  it("someone who shares a department, not everyone at the property", () => {
    expect(reachesPerson(bar, ["l1"], [at("l1", "d-bar")])).toBe(true);
    expect(reachesPerson(bar, ["l1"], [at("l1", "d-kitchen"), at("l1", "d-bar")])).toBe(true);
    expect(reachesPerson(bar, ["l1"], [at("l1", "d-kitchen")])).toBe(false);
  });

  it("not the general manager, who has no department, and nobody without a place of work", () => {
    expect(reachesPerson(bar, ["l1"], [at("l1", null)])).toBe(false);
    expect(reachesPerson(bar, ["l1"], [])).toBe(false);
  });

  it("everyone at the property for a whole-property assignment, and nobody elsewhere", () => {
    const duty = who({ wholePropertyLocationIds: new Set(["l1"]) });
    expect(reachesPerson(duty, ["l1"], [at("l1", "d-kitchen")])).toBe(true);
    expect(reachesPerson(duty, ["l1"], [at("l2", "d-other")])).toBe(false);
  });

  it("not somebody another property's manager added, while they have a place of their own", () => {
    const gm = who({ wholePropertyLocationIds: new Set(["l2"]) });
    const added = [at("l1", null), at("l2", "d-bar", true)];
    expect(reachesPerson(gm, ["l2"], added)).toBe(false);
    expect(sharesPlace(gm, ["l2"], added)).toBe(true);
    // Their own manager keeps them; when they stop there, they belong to the second property.
    expect(reachesPerson(who({ wholePropertyLocationIds: new Set(["l1"]) }), ["l1"], added)).toBe(
      true,
    );
    expect(reachesPerson(gm, ["l2"], [at("l2", "d-bar", true)])).toBe(true);
  });

  it("all departments still means their own properties; all properties means everyone", () => {
    const gm = who({ permissions: new Set(["departments.access_all"]) });
    expect(reachesPerson(gm, ["l1"], [at("l1", "d-kitchen")])).toBe(true);
    expect(reachesPerson(gm, ["l1"], [at("l2", null)])).toBe(false);
    expect(reachesPerson(who({ permissions: new Set(["locations.access_all"]) }), [], [])).toBe(
      true,
    );
  });
});
