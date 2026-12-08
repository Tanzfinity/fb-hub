import { describe, expect, it } from "vitest";
import {
  buildComplianceMatrix,
  complianceCsvRows,
  complianceQuery,
  countStatuses,
  isCompliant,
  manageableDepartmentIds,
  parseComplianceFilter,
  type ComplianceItem,
  type CompliancePerson,
} from "./competency";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const LOC = "00000000-0000-4000-8000-0000000000a1";
const KITCHEN = "00000000-0000-4000-8000-0000000000d1";
const T_HYG = "00000000-0000-4000-8000-0000000000f1";
const T_AID = "00000000-0000-4000-8000-0000000000f2";
const ROLE = "00000000-0000-4000-8000-0000000000e1";

const person = (
  id: string,
  name: string,
  extra: Partial<CompliancePerson> = {},
): CompliancePerson => ({
  membershipId: id,
  name,
  roleId: ROLE,
  roleName: "Team member",
  locationIds: [LOC],
  departmentIds: [],
  ...extra,
});
const item = (
  m: string,
  t: string,
  name: string,
  status: ComplianceItem["status"],
  expires: string | null = null,
): ComplianceItem => ({
  membership_id: m,
  qualification_type_id: t,
  qualification_name: name,
  status,
  certificate_id: status === "missing" ? null : `${m}-${t}`,
  expires_on: expires,
});

const people = [
  person(A, "Zoë", { departmentIds: [KITCHEN] }),
  person(B, "Amir"),
  person(C, "Chris"), // nothing required
];
const items = [
  item(A, T_HYG, "Food hygiene level 2", "valid", "2028-01-01"),
  item(A, T_AID, "First aid at work", "expiring", "2026-12-20"),
  item(B, T_HYG, "Food hygiene level 2", "missing"),
];
const none = parseComplianceFilter({});

describe("parseComplianceFilter", () => {
  it("defaults safely and ignores bad values", () => {
    expect(none).toEqual({
      locationId: null,
      departmentId: null,
      roleId: null,
      gapsOnly: false,
      days: 30,
    });
    expect(parseComplianceFilter({ location: "x'; drop", days: "45", gaps: "yes" })).toEqual(none);
  });
  it("reads valid values, taking the first of repeated ones", () => {
    const f = parseComplianceFilter({
      location: [LOC, B],
      department: KITCHEN,
      gaps: "1",
      days: "90",
    });
    expect(f).toMatchObject({ locationId: LOC, departmentId: KITCHEN, gapsOnly: true, days: 90 });
  });
  it("round-trips through the query string, leaving defaults out", () => {
    expect(complianceQuery(none)).toBe("");
    const f = parseComplianceFilter({ role: ROLE, gaps: "1", days: "60" });
    const back = parseComplianceFilter(Object.fromEntries(new URLSearchParams(complianceQuery(f))));
    expect(back).toEqual(f);
  });
});

describe("countStatuses and isCompliant", () => {
  it("counts each status; expiring still counts as held", () => {
    const c = countStatuses(items.filter((i) => i.membership_id === A));
    expect(c).toEqual({ required: 2, missing: 0, expired: 0, expiring: 1, valid: 1 });
    expect(isCompliant(c)).toBe(true);
    expect(isCompliant(countStatuses([{ status: "expired" }]))).toBe(false);
    expect(isCompliant(countStatuses([{ status: "missing" }]))).toBe(false);
  });
});

describe("buildComplianceMatrix", () => {
  it("lists people with requirements by name and the required columns", () => {
    const m = buildComplianceMatrix(items, people, none);
    expect(m.rows.map((r) => r.person.name)).toEqual(["Amir", "Zoë"]);
    expect(m.columns.map((c) => c.name)).toEqual(["First aid at work", "Food hygiene level 2"]);
    expect(m.rows[0].cells.has(T_AID)).toBe(false);
    expect(m.totals).toMatchObject({ people: 2, compliantPeople: 1, required: 3, missing: 1 });
  });
  it("filters by department, role and gaps only", () => {
    expect(
      buildComplianceMatrix(items, people, { ...none, departmentId: KITCHEN }).rows,
    ).toHaveLength(1);
    expect(buildComplianceMatrix(items, people, { ...none, roleId: A }).rows).toHaveLength(0);
    expect(buildComplianceMatrix(items, people, { ...none, locationId: B }).rows).toHaveLength(0);
    const gaps = buildComplianceMatrix(items, people, { ...none, gapsOnly: true });
    expect(gaps.rows.map((r) => r.person.name)).toEqual(["Amir"]);
    expect(gaps.columns.map((c) => c.name)).toEqual(["Food hygiene level 2"]);
  });
});

describe("complianceCsvRows", () => {
  it("writes one line per person and required qualification", () => {
    const m = buildComplianceMatrix(items, people, none);
    const rows = complianceCsvRows(
      m,
      (s) => s.toUpperCase(),
      (d) => d.split("-").reverse().join("/"),
    );
    expect(rows).toEqual([
      ["Amir", "Team member", "Food hygiene level 2", "MISSING", ""],
      ["Zoë", "Team member", "First aid at work", "EXPIRING", "20/12/2026"],
      ["Zoë", "Team member", "Food hygiene level 2", "VALID", "01/01/2028"],
    ]);
  });
});

describe("manageableDepartmentIds", () => {
  const depts = [
    { id: "k1", location_id: "s1" },
    { id: "f1", location_id: "s1" },
    { id: "k2", location_id: "s2" },
    { id: "all", location_id: null },
  ];
  it("allows only own departments for a department placement", () => {
    const ids = manageableDepartmentIds(depts, [{ location_id: "s1", department_id: "k1" }]);
    expect([...ids]).toEqual(["k1"]);
  });
  it("allows every department at a whole-site placement, and business-wide ones", () => {
    const ids = manageableDepartmentIds(depts, [{ location_id: "s1", department_id: null }]);
    expect([...ids]).toEqual(["k1", "f1", "all"]);
  });
  it("allows nothing without placements", () => {
    expect(manageableDepartmentIds(depts, []).size).toBe(0);
  });
});
