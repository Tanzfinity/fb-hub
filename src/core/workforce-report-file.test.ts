import { describe, expect, it } from "vitest";
import { labourCostSections, workforceSections } from "./workforce-report-file";

const t = (k: string) => k;

const attendance = [
  {
    membership_id: "m1",
    full_name: "Ann",
    shifts: 5,
    late_count: 1,
    late_minutes: 12,
    early_count: 0,
    no_shows: 0,
    recorded_absences: 1,
  },
];
const overtime = [
  {
    membership_id: "m1",
    full_name: "Ann",
    week_start: "2026-11-30",
    worked_minutes: 2700,
    contracted_hours: 40,
  },
  {
    membership_id: "m2",
    full_name: "Bob",
    week_start: "2026-11-30",
    worked_minutes: 1200,
    contracted_hours: 30,
  },
  {
    membership_id: "m3",
    full_name: "Cy",
    week_start: "2026-11-30",
    worked_minutes: 600,
    contracted_hours: null,
  },
];
const training = [
  {
    shift_id: "s1",
    membership_id: "m1",
    full_name: "Ann",
    location_id: "l1",
    department_id: "d1",
    work_date: "2026-12-01",
    rota_minutes: 240,
    worked_minutes: 230,
    cost_pence: 5000,
  },
];

describe("workforceSections", () => {
  it("includes only the sections the person may see", () => {
    const s = workforceSections({
      access: { attendance: true, training: false },
      attendance,
      overtime,
      training,
      departments: new Map(),
      t,
    });
    expect(s.map((x) => x.heading)).toEqual(["attendance", "overtime"]);
  });
  it("lists only weeks over contracted hours, with hours over", () => {
    const [, ot] = workforceSections({
      access: { attendance: true, training: false },
      attendance,
      overtime,
      training,
      departments: new Map(),
      t,
    });
    expect(ot.rows).toEqual([["Ann", "30/11/2026", 45, 40, 5]]);
  });
  it("never carries pay in the training section", () => {
    const [tr] = workforceSections({
      access: { attendance: false, training: true },
      attendance,
      overtime,
      training,
      departments: new Map([["d1", "Kitchen"]]),
      t,
    });
    expect(tr.columns.map((c) => c.label)).not.toContain("paid");
    expect(tr.rows).toEqual([["01/12/2026", "Ann", "Kitchen", 4, 3.83]]);
    expect(JSON.stringify(tr.rows)).not.toContain("5000");
  });
});

describe("labourCostSections", () => {
  it("costs by property and department, and lists rate changes in pence", () => {
    const [cost, changes] = labourCostSections({
      cost: [
        {
          location_id: "l1",
          department_id: null,
          worked_minutes: 90,
          cost_pence: 1500,
          uncosted_entries: 1,
          training_minutes: 0,
          training_pence: 0,
        },
      ],
      changes: [
        {
          full_name: "Ann",
          pay_type: "hourly",
          amount_pence: 1250,
          previous_pence: 1200,
          effective_from: "2026-12-01",
          note: null,
        },
      ],
      places: new Map([["l1", "Oakmere"]]),
      departments: new Map(),
      t,
    });
    expect(cost.rows).toEqual([["Oakmere", "noDepartment", 1.5, 1500, 0, 0, 1]]);
    expect(cost.columns[3].kind).toBe("pence");
    expect(changes.rows).toEqual([["Ann", "hourly", 1200, 1250, "01/12/2026", ""]]);
  });
});

describe("workforcePeriod", () => {
  it("defaults to the last 28 days and keeps at most 92 days, in order", async () => {
    const { workforcePeriod } = await import("./workforce-report-file");
    expect(workforcePeriod({}, "2026-12-10")).toEqual({
      from: "2026-11-13",
      to: "2026-12-10",
      clamped: false,
    });
    expect(workforcePeriod({ from: "2026-12-10", to: "2026-12-01" }, "2026-12-10")).toEqual({
      from: "2026-12-01",
      to: "2026-12-10",
      clamped: false,
    });
    expect(workforcePeriod({ from: "2026-01-01", to: "2026-12-10" }, "2026-12-10")).toEqual({
      from: "2026-09-09",
      to: "2026-12-10",
      clamped: true,
    });
    expect(workforcePeriod({ from: "nope", to: ["x"] }, "2026-12-10").to).toBe("2026-12-10");
  });
});
