import { describe, expect, it } from "vitest";
import {
  coverage,
  daysInside,
  hourlyStaffing,
  inRange,
  leaveBalance,
  leaveYear,
  rankCandidates,
  sortPeople,
  type PlanShift,
} from "./planning";

// Week of Monday 07/12/2026 (GMT, so London time = UTC).
const days = [
  "2026-12-07",
  "2026-12-08",
  "2026-12-09",
  "2026-12-10",
  "2026-12-11",
  "2026-12-12",
  "2026-12-13",
];
const s = (
  id: string,
  person: string,
  from: string,
  to: string,
  extra: Partial<PlanShift> = {},
): PlanShift => ({
  id,
  membershipId: person,
  startsAt: `${from}:00Z`,
  endsAt: `${to}:00Z`,
  breakMinutes: 30,
  departmentId: null,
  roleLabel: null,
  ...extra,
});

describe("coverage", () => {
  const req = {
    id: "r1",
    weekday: 5,
    startTime: "18:00",
    endTime: "22:00",
    headcount: 3,
    departmentId: null,
    roleLabel: null,
  };

  it("counts people on for the whole period, and open shifts separately", () => {
    const shifts = [
      s("a", "p1", "2026-12-11T17:00", "2026-12-11T23:00"),
      s("b", "p2", "2026-12-11T18:00", "2026-12-12T01:00"),
      s("c", "p3", "2026-12-11T19:00", "2026-12-11T23:00"), // starts late: not counted
      s("d", "", "2026-12-11T18:00", "2026-12-11T22:00"),
    ];
    const [c] = coverage(days, [req], shifts);
    expect(c.date).toBe("2026-12-11");
    expect(c.scheduled).toBe(2);
    expect(c.open).toBe(1);
  });

  it("only counts the department and role the level is for", () => {
    const shifts = [
      s("a", "p1", "2026-12-11T17:00", "2026-12-11T23:00", { roleLabel: "Bar" }),
      s("b", "p2", "2026-12-11T17:00", "2026-12-11T23:00", { roleLabel: "Floor" }),
      s("c", "p3", "2026-12-11T17:00", "2026-12-11T23:00", {
        roleLabel: "bar ",
        departmentId: "d1",
      }),
    ];
    expect(coverage(days, [{ ...req, roleLabel: "Bar" }], shifts)[0].scheduled).toBe(2);
    expect(coverage(days, [{ ...req, departmentId: "d1" }], shifts)[0].scheduled).toBe(1);
  });

  it("counts an overnight shift from the day before into the early hours", () => {
    const early = { ...req, weekday: 6, startTime: "00:00", endTime: "01:00" };
    const shifts = [s("a", "p1", "2026-12-11T20:00", "2026-12-12T02:00")];
    expect(coverage(days, [early], shifts)[0].scheduled).toBe(1);
  });
});

describe("rankCandidates", () => {
  const base = {
    weekStartIso: "2026-12-07T00:00:00Z",
    weekEndIso: "2026-12-14T00:00:00Z",
    leave: [] as { membershipId: string; startsOn: string; endsOn: string }[],
    unavailable: [] as {
      membershipId: string;
      weekday: number;
      startTime: string | null;
      endTime: string | null;
    }[],
    optedOut: new Set<string>(),
    contracted: new Map<string, number | null>(),
  };
  const open = {
    startsAt: "2026-12-09T18:00:00Z",
    endsAt: "2026-12-09T23:00:00Z",
    breakMinutes: 0,
  };

  it("puts free people first and explains why others are not", () => {
    const ranked = rankCandidates({
      ...base,
      shift: open,
      people: ["busy", "leave", "unavail", "rest", "free"],
      shifts: [
        s("x", "busy", "2026-12-09T17:00", "2026-12-09T20:00"),
        s("y", "rest", "2026-12-10T06:00", "2026-12-10T12:00"),
      ],
      leave: [{ membershipId: "leave", startsOn: "2026-12-09", endsOn: "2026-12-09" }],
      unavailable: [{ membershipId: "unavail", weekday: 3, startTime: "17:00", endTime: "23:59" }],
    });
    expect(ranked[0]).toMatchObject({ membershipId: "free", blockers: [] });
    const why = Object.fromEntries(ranked.map((c) => [c.membershipId, c.blockers]));
    expect(why.busy).toContain("shift");
    expect(why.leave).toEqual(["leave"]);
    expect(why.unavail).toEqual(["unavailable"]);
    expect(why.rest).toEqual(["rest"]);
  });

  it("flags going over 48 hours unless the person has opted out", () => {
    const long = ["07", "08", "10", "11"].flatMap((d, i) => [
      s(`l${i}`, "p1", `2026-12-${d}T06:00`, `2026-12-${d}T18:30`),
    ]);
    const args = { ...base, shift: open, people: ["p1"], shifts: long };
    expect(rankCandidates(args)[0].blockers).toContain("hours");
    expect(rankCandidates({ ...args, optedOut: new Set(["p1"]) })[0].blockers).not.toContain(
      "hours",
    );
  });

  it("prefers people furthest below their contracted hours", () => {
    const ranked = rankCandidates({
      ...base,
      shift: open,
      people: ["full", "short"],
      shifts: [
        s("a", "full", "2026-12-07T09:00", "2026-12-07T17:00"),
        s("b", "short", "2026-12-07T09:00", "2026-12-07T13:00"),
      ],
      contracted: new Map([
        ["full", 8],
        ["short", 30],
      ]),
    });
    expect(ranked.map((c) => c.membershipId)).toEqual(["short", "full"]);
  });
});

describe("leave balance", () => {
  it("works out the leave year from its start month", () => {
    expect(leaveYear("2026-12-02", 1)).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(leaveYear("2026-03-15", 4)).toEqual({ from: "2025-04-01", to: "2026-03-31" });
    expect(leaveYear("2026-04-01", 4)).toEqual({ from: "2026-04-01", to: "2027-03-31" });
  });

  it("counts calendar days inside the year only", () => {
    expect(daysInside("2026-12-30", "2027-01-02", "2026-01-01", "2026-12-31")).toBe(2);
    expect(daysInside("2027-01-05", "2027-01-06", "2026-01-01", "2026-12-31")).toBe(0);
  });

  it("separates booked and requested annual leave", () => {
    const b = leaveBalance({
      today: "2026-12-02",
      startMonth: 1,
      entitlement: 28,
      requests: [
        { kind: "annual_leave", status: "approved", startsOn: "2026-06-01", endsOn: "2026-06-05" },
        { kind: "annual_leave", status: "pending", startsOn: "2026-12-21", endsOn: "2026-12-22" },
        { kind: "unpaid", status: "approved", startsOn: "2026-07-01", endsOn: "2026-07-03" },
        { kind: "annual_leave", status: "declined", startsOn: "2026-08-01", endsOn: "2026-08-03" },
      ],
    });
    expect(b).toMatchObject({ booked: 5, pending: 2, left: 23 });
  });

  it("counts a request waiting for the person's answer as requested, not withdrawn ones", () => {
    const b = leaveBalance({
      today: "2026-12-02",
      startMonth: 1,
      entitlement: 28,
      requests: [
        {
          kind: "annual_leave",
          status: "clarification_requested",
          startsOn: "2026-12-21",
          endsOn: "2026-12-23",
        },
        { kind: "annual_leave", status: "withdrawn", startsOn: "2026-08-01", endsOn: "2026-08-03" },
      ],
    });
    expect(b).toMatchObject({ booked: 0, pending: 3, left: 28 });
  });

  it("counts part-day leave as a share of a leave day", () => {
    const part = { kind: "annual_leave", startsOn: "2026-06-01", endsOn: "2026-06-01" };
    const b = leaveBalance({
      today: "2026-12-02",
      startMonth: 1,
      entitlement: 28,
      dayHours: 8,
      requests: [
        { ...part, status: "approved", startTime: "09:00:00", endTime: "12:00:00" },
        { ...part, status: "pending", startTime: "13:00", endTime: "17:00" },
        { ...part, status: "approved", startTime: "06:00", endTime: "18:00" },
      ],
    });
    expect(b).toMatchObject({ booked: 1.38, pending: 0.5, left: 26.63 });
  });
});

describe("hourlyStaffing", () => {
  it("counts people on duty and the level needed in each hour", () => {
    const rows = hourlyStaffing(
      "2026-12-07",
      [
        { startsAt: "2026-12-07T09:00:00Z", endsAt: "2026-12-07T17:00:00Z" },
        { startsAt: "2026-12-07T12:30:00Z", endsAt: "2026-12-07T23:00:00Z" },
        { startsAt: "2026-12-07T22:00:00Z", endsAt: "2026-12-08T02:00:00Z" },
      ],
      [
        { weekday: 1, startTime: "12:00", endTime: "14:00", headcount: 3 },
        { weekday: 2, startTime: "12:00", endTime: "14:00", headcount: 9 },
      ],
    );
    expect(rows).toHaveLength(24);
    expect(rows[8]).toEqual({ hour: 8, onDuty: 0, needed: 0 });
    expect(rows[12]).toEqual({ hour: 12, onDuty: 2, needed: 3 });
    expect(rows[13].needed).toBe(3);
    expect(rows[14].needed).toBe(0);
    expect(rows[22].onDuty).toBe(2);
    expect(rows[23].onDuty).toBe(1);
  });
});

describe("sortPeople", () => {
  const people = [
    { membershipId: "a", name: "Zoe" },
    { membershipId: "b", name: "Adam" },
    { membershipId: "c", name: "Mia" },
  ];
  const shifts = [
    { membershipId: "a", startsAt: "2026-12-07T08:00:00Z", hours: 8 },
    { membershipId: "a", startsAt: "2026-12-08T08:00:00Z", hours: 8 },
    { membershipId: "c", startsAt: "2026-12-07T06:00:00Z", hours: 4 },
    { membershipId: null, startsAt: "2026-12-07T05:00:00Z", hours: 9 },
  ];
  it("sorts by name, hours and earliest start", () => {
    expect(sortPeople(people, "name", shifts).map((p) => p.name)).toEqual(["Adam", "Mia", "Zoe"]);
    expect(sortPeople(people, "hours", shifts).map((p) => p.name)).toEqual(["Zoe", "Mia", "Adam"]);
    expect(sortPeople(people, "start", shifts).map((p) => p.name)).toEqual(["Mia", "Zoe", "Adam"]);
  });
});

describe("inRange", () => {
  it("treats missing ends as open", () => {
    expect(inRange("2026-12-07", null, null)).toBe(true);
    expect(inRange("2026-12-07", "2026-12-08", null)).toBe(false);
    expect(inRange("2026-12-07", null, "2026-12-07")).toBe(true);
  });
});
