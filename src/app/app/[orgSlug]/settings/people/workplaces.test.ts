import { describe, expect, it } from "vitest";
import { workplaceChanges } from "./workplaces";

const SITE = "11111111-1111-4111-8111-111111111111";
const SITE2 = "22222222-2222-4222-8222-222222222222";
const BAR = "33333333-3333-4333-8333-333333333333";
const KITCHEN = "44444444-4444-4444-8444-444444444444";
const FAR = "55555555-5555-4555-8555-555555555555";

const visible = new Set([SITE, SITE2]);
const deptLocation = new Map<string, string | null>([
  [BAR, SITE],
  [KITCHEN, SITE],
  [FAR, SITE2],
]);
const form = (pairs: [string, string][]) => pairs as [string, FormDataEntryValue][];

describe("workplaceChanges", () => {
  it("adds two departments at a property, with a main one", () => {
    const out = workplaceChanges(
      form([
        ["orgSlug", "x"],
        ["$ACTION_ID_abc", ""],
        [`assign_${SITE}`, "1"],
        [`dept_${SITE}`, BAR],
        [`dept_${SITE}`, KITCHEN],
        [`primary_${SITE}`, KITCHEN],
      ]),
      visible,
      deptLocation,
      [],
    );
    expect(out).toEqual([{ locationId: SITE, departments: [BAR, KITCHEN], primary: KITCHEN }]);
  });

  it("leaves unchanged properties out", () => {
    const out = workplaceChanges(
      form([
        [`assign_${SITE}`, "1"],
        [`dept_${SITE}`, KITCHEN],
        [`dept_${SITE}`, BAR],
        [`primary_${SITE}`, BAR],
        [`assign_${SITE2}`, "1"],
      ]),
      visible,
      deptLocation,
      [
        { location_id: SITE, department_id: BAR, is_main_department: true },
        { location_id: SITE, department_id: KITCHEN, is_main_department: false },
      ],
    );
    expect(out).toEqual([]);
  });

  it("reads whole property and not working there", () => {
    const out = workplaceChanges(
      form([
        [`assign_${SITE}`, "1"],
        [`whole_${SITE}`, "1"],
        [`dept_${SITE}`, BAR], // whole property wins
        [`assign_${SITE2}`, "1"],
      ]),
      visible,
      deptLocation,
      [
        { location_id: SITE, department_id: BAR, is_main_department: true },
        { location_id: SITE2, department_id: null, is_main_department: false },
      ],
    );
    expect(out).toEqual([
      { locationId: SITE, departments: [], primary: null },
      { locationId: SITE2, departments: null, primary: null },
    ]);
  });

  it("adds the new property before it removes the old one", () => {
    const out = workplaceChanges(
      form([
        [`assign_${SITE}`, "1"],
        [`assign_${SITE2}`, "1"],
        [`whole_${SITE2}`, "1"],
      ]),
      visible,
      deptLocation,
      [{ location_id: SITE, department_id: null, is_main_department: false }],
    );
    expect(out?.map((c) => [c.locationId, c.departments])).toEqual([
      [SITE2, []],
      [SITE, null],
    ]);
  });

  it("changes only the main department", () => {
    const out = workplaceChanges(
      form([
        [`assign_${SITE}`, "1"],
        [`dept_${SITE}`, BAR],
        [`dept_${SITE}`, KITCHEN],
        [`primary_${SITE}`, KITCHEN],
      ]),
      visible,
      deptLocation,
      [
        { location_id: SITE, department_id: BAR, is_main_department: true },
        { location_id: SITE, department_id: KITCHEN, is_main_department: false },
      ],
    );
    expect(out).toEqual([{ locationId: SITE, departments: [BAR, KITCHEN], primary: KITCHEN }]);
  });

  it("refuses departments of another property, unknown properties and a main one not chosen", () => {
    const cases: [string, string][][] = [
      [
        [`assign_${SITE}`, "1"],
        [`dept_${SITE}`, FAR],
      ],
      [[`assign_${BAR}`, "1"]],
      [
        [`assign_${SITE}`, "1"],
        [`dept_${SITE}`, BAR],
        [`primary_${SITE}`, KITCHEN],
      ],
      [
        [`assign_${SITE}`, "1"],
        [`dept_${SITE}`, "not-a-uuid"],
      ],
      [
        [`assign_${SITE}`, "1"],
        [`whole_${SITE}`, "yes"],
      ],
    ];
    for (const c of cases) expect(workplaceChanges(form(c), visible, deptLocation, [])).toBeNull();
  });
});
