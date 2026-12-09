import { describe, expect, it } from "vitest";
import { checkRota, DEFAULT_RULES, gate, readRules, type CheckShift } from "./checks";
import type { YoungBand } from "./young-workers";

const s = (over: Partial<CheckShift>): CheckShift => ({
  id: "s1",
  membershipId: "ann",
  departmentId: null,
  startsAt: "2026-12-08T09:00:00.000Z",
  endsAt: "2026-12-08T17:00:00.000Z",
  breakMinutes: 30,
  roleLabel: null,
  isTraining: false,
  requiredSkillId: null,
  ...over,
});
const base = {
  rules: DEFAULT_RULES,
  weekStartIso: "2026-12-07T00:00:00.000Z",
  weekEndIso: "2026-12-14T00:00:00.000Z",
  days: [
    "2026-12-07",
    "2026-12-08",
    "2026-12-09",
    "2026-12-10",
    "2026-12-11",
    "2026-12-12",
    "2026-12-13",
  ],
  otherShifts: [],
  leave: [],
  newLeave: [],
  unavailable: [],
  daysOff: new Set<string>(),
  optedOut: new Set<string>(),
  contracted: new Map<string, number | null>(),
  skills: new Map<string, Set<string>>(),
  requirements: [],
  blackouts: [],
  youngBands: [] as YoungBand[],
};
const ann18: YoungBand[] = [
  { membershipId: "ann", band: "u18", fromDate: "2026-12-07", toDate: "2026-12-13" },
];
const touchAnn = {
  touchedShifts: new Set(["s1", "s2"]),
  touchedPeople: new Set(["ann"]),
  touchedDays: new Set(["2026-12-08", "2026-12-09"]),
};
const rules = (issues: ReturnType<typeof checkRota>) => issues.map((i) => i.rule).sort();

describe("checkRota", () => {
  it("reports problems the changes cause, not old ones elsewhere", () => {
    const shifts = [
      s({}),
      // Ann again at 01:00 the next day: too little rest.
      s({
        id: "s2",
        startsAt: "2026-12-09T01:00:00.000Z",
        endsAt: "2026-12-09T05:00:00.000Z",
        breakMinutes: 0,
      }),
      // Bob has a 10-hour shift without a break, but nobody touched it.
      s({ id: "s3", membershipId: "bob", endsAt: "2026-12-08T19:00:00.000Z", breakMinutes: 0 }),
    ];
    const issues = checkRota({
      ...base,
      shifts,
      touchedShifts: new Set(["s2"]),
      touchedPeople: new Set(["ann"]),
      touchedDays: new Set(["2026-12-09"]),
    });
    expect(issues.map((i) => i.rule)).toEqual(["rest_between"]);
    expect(issues[0]).toMatchObject({ level: "warn", shiftId: "s2", date: "2026-12-09" });
  });

  it("checks leave, days off, skills, contracted hours, staffing and blackouts", () => {
    const issues = checkRota({
      ...base,
      rules: { ...DEFAULT_RULES, skills: "block" },
      shifts: [s({ requiredSkillId: "sk-fire" })],
      touchedShifts: new Set(["s1"]),
      touchedPeople: new Set(["ann"]),
      touchedDays: new Set(["2026-12-08"]),
      leave: [{ membershipId: "ann", startsOn: "2026-12-08", endsOn: "2026-12-08" }],
      daysOff: new Set(["ann|2026-12-08"]),
      contracted: new Map([["ann", 4]]),
      requirements: [
        {
          id: "r",
          weekday: 2,
          startTime: "08:00",
          endTime: "12:00",
          headcount: 2,
          departmentId: null,
          roleLabel: null,
        },
      ],
      newLeave: [{ membershipId: "ann", startsOn: "2026-12-20", endsOn: "2026-12-27" }],
      blackouts: [{ startsOn: "2026-12-24", endsOn: "2026-12-26", name: "Christmas" }],
    });
    const rules = issues.map((i) => i.rule).sort();
    expect(rules).toEqual([
      "blackout",
      "day_off",
      "on_leave",
      "over_contract",
      "skills",
      "understaffed",
    ]);
    expect(issues.find((i) => i.rule === "skills")!.level).toBe("block");
  });

  it("switching a rule off removes it", () => {
    const issues = checkRota({
      ...base,
      rules: { ...DEFAULT_RULES, on_leave: "off" },
      shifts: [s({})],
      touchedShifts: new Set(["s1"]),
      touchedPeople: new Set(["ann"]),
      touchedDays: new Set(),
      leave: [{ membershipId: "ann", startsOn: "2026-12-08", endsOn: "2026-12-08" }],
    });
    expect(issues).toEqual([]);
  });
});

describe("young workers", () => {
  it("young worker 9 h gets young_daily_hours at override", () => {
    const issues = checkRota({
      ...base,
      ...touchAnn,
      youngBands: ann18,
      shifts: [s({ endsAt: "2026-12-08T18:30:00.000Z" })],
    });
    expect(issues).toEqual([
      expect.objectContaining({ rule: "young_daily_hours", level: "override", value: 9 }),
    ]);
  });
  it("young worker short rest gets young_rest_between and not rest_between", () => {
    const shifts = [
      s({ startsAt: "2026-12-08T12:00:00.000Z", endsAt: "2026-12-08T20:00:00.000Z" }),
      s({ id: "s2", startsAt: "2026-12-09T06:00:00.000Z", endsAt: "2026-12-09T12:00:00.000Z" }),
    ];
    const issues = checkRota({ ...base, ...touchAnn, youngBands: ann18, shifts });
    expect(rules(issues)).toEqual(["young_rest_between"]);
    expect(issues[0]).toMatchObject({ level: "override", shiftId: "s2", value: 10 });
  });
  it("young worker gets young_break, not break", () => {
    const shifts = [s({ breakMinutes: 0 })]; // 8 h with no break
    expect(rules(checkRota({ ...base, ...touchAnn, youngBands: ann18, shifts }))).toEqual([
      "young_break",
    ]);
  });
  it("00:30 start is blocked by default", () => {
    const shifts = [
      s({
        startsAt: "2026-12-09T00:30:00.000Z",
        endsAt: "2026-12-09T03:00:00.000Z",
        breakMinutes: 0,
      }),
    ];
    const issues = checkRota({ ...base, ...touchAnn, youngBands: ann18, shifts });
    expect(issues.find((i) => i.rule === "young_night_core")?.level).toBe("block");
  });
  it("adult unaffected", () => {
    const shifts = [s({ breakMinutes: 0 })];
    expect(rules(checkRota({ ...base, ...touchAnn, shifts }))).toEqual(["break"]);
  });
  it("adult short rest is a warning by default and the gate lets it save", () => {
    const shifts = [
      s({ startsAt: "2026-12-08T12:00:00.000Z", endsAt: "2026-12-08T20:00:00.000Z" }),
      s({ id: "s2", startsAt: "2026-12-09T06:00:00.000Z", endsAt: "2026-12-09T12:00:00.000Z" }),
    ];
    const issues = checkRota({ ...base, ...touchAnn, shifts });
    expect(issues).toEqual([expect.objectContaining({ rule: "rest_between", level: "warn" })]);
    expect(gate(issues, {}, false).ok).toBe(true);
  });
  it("readRules keeps a saved young rule level and a saved override for rest_between", () => {
    expect(readRules({ young_night_core: "warn", rest_between: "override" })).toMatchObject({
      young_night_core: "warn",
      rest_between: "override",
      young_rest_between: "override",
      under_16: "override",
    });
  });
});

describe("gate", () => {
  const issues = checkRota({
    ...base,
    shifts: [s({})],
    touchedShifts: new Set(["s1"]),
    touchedPeople: new Set(["ann"]),
    touchedDays: new Set(),
    leave: [{ membershipId: "ann", startsOn: "2026-12-08", endsOn: "2026-12-08" }],
  });
  it("needs a reason and the override permission", () => {
    expect(gate(issues, {}, true).ok).toBe(false);
    expect(gate(issues, { [issues[0].key]: "Cover agreed" }, false).ok).toBe(false);
    expect(gate(issues, { [issues[0].key]: "Cover agreed" }, true).ok).toBe(true);
  });
  it("a blocking rule cannot be overridden", () => {
    const blocked = issues.map((i) => ({ ...i, level: "block" as const }));
    expect(gate(blocked, { [issues[0].key]: "Cover agreed" }, true).ok).toBe(false);
  });
  it("reads saved rules safely", () => {
    expect(readRules({ break: "block", nonsense: "x", skills: "maybe" })).toMatchObject({
      break: "block",
      skills: "warn",
    });
  });
});
