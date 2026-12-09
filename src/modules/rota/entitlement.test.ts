import { describe, expect, it } from "vitest";
import {
  accrueIrregular,
  countsAsLeaveDay,
  fixedEntitlement,
  holidayBalance,
  holidayBasis,
  leaveTaken,
  normalDayHours,
  roundAccrual,
  type EntitlementFacts,
} from "./entitlement";

describe("holidayBasis", () => {
  it("follows the employment type unless a basis is set", () => {
    expect(holidayBasis("full_time", null)).toBe("fixed");
    expect(holidayBasis("part_time", null)).toBe("fixed");
    expect(holidayBasis("apprentice", null)).toBe("fixed");
    expect(holidayBasis(null, null)).toBe("fixed");
    expect(holidayBasis("casual", null)).toBe("irregular");
    expect(holidayBasis("part_time", "irregular")).toBe("irregular");
    expect(holidayBasis("casual", "fixed")).toBe("fixed");
  });

  it("always treats agency workers as agency", () => {
    expect(holidayBasis("agency", null)).toBe("agency");
    expect(holidayBasis("agency", "fixed")).toBe("agency");
  });
});

describe("normalDayHours", () => {
  it("divides contracted hours by the days worked a week", () => {
    expect(normalDayHours({ contractedHours: 40, workingDays: null, orgDayHours: 8 })).toBe(8);
    expect(normalDayHours({ contractedHours: 24, workingDays: [1, 2, 3], orgDayHours: 8 })).toBe(8);
    expect(normalDayHours({ contractedHours: 30, workingDays: [5, 6, 7, 1], orgDayHours: 8 })).toBe(
      7.5,
    );
  });

  it("uses the business's leave day hours without contracted hours", () => {
    expect(normalDayHours({ contractedHours: null, workingDays: [1, 2], orgDayHours: 7 })).toBe(7);
    expect(normalDayHours({ contractedHours: 0, workingDays: null, orgDayHours: 0 })).toBe(8);
  });
});

describe("fixedEntitlement", () => {
  it("gives 5.6 weeks pro rata to the normal week", () => {
    expect(fixedEntitlement({ daysPerWeek: 5, dayHours: 8, orgDefaultDays: 28 })).toEqual({
      days: 28,
      hours: 224,
    });
    expect(fixedEntitlement({ daysPerWeek: 3, dayHours: 6, orgDefaultDays: 28 })).toEqual({
      days: 16.8,
      hours: 100.8,
    });
  });

  it("caps the statutory figure at 28 days", () => {
    expect(fixedEntitlement({ daysPerWeek: 6, dayHours: 8, orgDefaultDays: 28 })).toEqual({
      days: 28,
      hours: 224,
    });
  });

  it("keeps a business's extra days, pro rata, and never goes below statutory", () => {
    expect(fixedEntitlement({ daysPerWeek: 5, dayHours: 8, orgDefaultDays: 33 }).days).toBe(33);
    expect(fixedEntitlement({ daysPerWeek: 2.5, dayHours: 8, orgDefaultDays: 33 }).days).toBe(16.5);
    expect(fixedEntitlement({ daysPerWeek: 5, dayHours: 8, orgDefaultDays: 20 }).days).toBe(28);
  });
});

describe("roundAccrual", () => {
  it("rounds half an hour or more up to the next hour and keeps smaller fractions", () => {
    expect(roundAccrual(4.5)).toBe(5);
    expect(roundAccrual(4.83)).toBe(5);
    expect(roundAccrual(4.49)).toBe(4.49);
    expect(roundAccrual(4.123)).toBe(4.123);
    expect(roundAccrual(3)).toBe(3);
    expect(roundAccrual(0)).toBe(0);
  });
});

describe("accrueIrregular", () => {
  const day = (date: string, hours: number) => ({ date, minutes: hours * 60 });

  it("accrues 12.07% per calendar month, rounding each month", () => {
    // January 100 h → 12.07 h; February 41 h → 4.9487 → 5 h.
    const r = accrueIrregular({
      days: [day("2026-01-05", 60), day("2026-01-20", 40), day("2026-02-02", 41)],
      period: "monthly",
    });
    expect(r.periods).toEqual([
      { start: "2026-01-01", workedHours: 100, accruedHours: 12.07 },
      { start: "2026-02-01", workedHours: 41, accruedHours: 5 },
    ]);
    expect(r.accruedHours).toBe(17.07);
    expect(r.capHours).not.toBeNull();
  });

  it("groups weekly periods from Monday", () => {
    // Sun 04/01 belongs to the week of Mon 29/12/2025; Mon 05/01 starts a new week.
    const r = accrueIrregular({
      days: [day("2026-01-04", 10), day("2026-01-05", 10), day("2026-01-11", 10)],
      period: "weekly",
    });
    expect(r.periods.map((p) => [p.start, p.workedHours])).toEqual([
      ["2025-12-29", 10],
      ["2026-01-05", 20],
    ]);
    // 10 × 12.07% = 1.207; 20 × 12.07% = 2.414 (kept to four decimals, never rounded down).
    expect(r.accruedHours).toBe(3.621);
  });

  it("caps the year at 5.6 times the average week worked", () => {
    // 52 weeks of 40 h: accrual 251.06 h, cap 5.6 × 40 = 224 h.
    const days = Array.from({ length: 52 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 0, 5 + i * 7));
      return day(d.toISOString().slice(0, 10), 40);
    });
    const r = accrueIrregular({ days, period: "weekly" });
    expect(r.capHours).toBe(224);
    expect(r.accruedHours).toBe(224);
  });

  it("is zero without approved hours", () => {
    expect(accrueIrregular({ days: [], period: "monthly" })).toEqual({
      periods: [],
      accruedHours: 0,
      capHours: null,
    });
  });
});

describe("countsAsLeaveDay", () => {
  it("counts only the person's working days when they are known", () => {
    // 2026-12-12 is a Saturday, 2026-12-14 a Monday.
    expect(countsAsLeaveDay("2026-12-12", [6, 7], "2026-12-12", "2026-12-14")).toBe(true);
    expect(countsAsLeaveDay("2026-12-14", [6, 7], "2026-12-12", "2026-12-14")).toBe(false);
  });

  it("without working days: weekdays, or every day of leave that falls only at a weekend", () => {
    expect(countsAsLeaveDay("2026-12-12", null, "2026-12-11", "2026-12-14")).toBe(false);
    expect(countsAsLeaveDay("2026-12-11", null, "2026-12-11", "2026-12-14")).toBe(true);
    expect(countsAsLeaveDay("2026-12-12", null, "2026-12-12", "2026-12-13")).toBe(true);
  });
});

describe("leaveTaken", () => {
  const year = { from: "2026-01-01", to: "2026-12-31" };
  const base = { kind: "annual_leave", startTime: null, endTime: null, hoursPerDay: null };

  it("counts working days only, bank holidays on working days included (review C, I7)", () => {
    // Thu 24/12 to Tue 29/12/2026, working Monday to Friday: 26–27/12 are a weekend. Fri 25/12
    // and Mon 28/12 are bank holidays on working days, so they use balance (payroll pays them).
    const r = leaveTaken({
      year,
      workingDays: [1, 2, 3, 4, 5],
      dayHours: 8,
      requests: [{ ...base, status: "approved", startsOn: "2026-12-24", endsOn: "2026-12-29" }],
    });
    expect(r).toEqual({ bookedHours: 32, pendingHours: 0 });
  });

  it("counts a bank holiday booked as the bank holiday type", () => {
    const r = leaveTaken({
      year,
      workingDays: null,
      dayHours: 8,
      requests: [
        {
          ...base,
          status: "approved",
          startsOn: "2026-12-25",
          endsOn: "2026-12-25",
          bankHolidayType: true,
        },
      ],
    });
    expect(r.bookedHours).toBe(8);
  });

  it("counts part days by their hours and keeps requested leave apart", () => {
    const r = leaveTaken({
      year,
      workingDays: [1, 2, 3, 4, 5],
      dayHours: 7.5,
      requests: [
        {
          ...base,
          status: "approved",
          startsOn: "2026-06-01",
          endsOn: "2026-06-01",
          startTime: "09:00",
          endTime: "12:30",
        },
        { ...base, status: "pending", startsOn: "2026-06-02", endsOn: "2026-06-03" },
        {
          ...base,
          status: "clarification_requested",
          startsOn: "2026-06-04",
          endsOn: "2026-06-04",
        },
        { ...base, status: "declined", startsOn: "2026-06-08", endsOn: "2026-06-09" },
        {
          ...base,
          kind: "unpaid",
          status: "approved",
          startsOn: "2026-06-10",
          endsOn: "2026-06-10",
        },
        {
          ...base,
          status: "approved",
          startsOn: "2026-06-11",
          endsOn: "2026-06-11",
          hoursPerDay: 4,
        },
      ],
    });
    expect(r).toEqual({ bookedHours: 7.5, pendingHours: 22.5 });
  });

  it("counts only the days inside the leave year", () => {
    const r = leaveTaken({
      year,
      workingDays: null,
      dayHours: 8,
      requests: [{ ...base, status: "approved", startsOn: "2026-12-31", endsOn: "2027-01-04" }],
    });
    expect(r.bookedHours).toBe(8);
  });
});

describe("holidayBalance", () => {
  const facts = (over: Partial<EntitlementFacts> = {}): EntitlementFacts => ({
    membershipId: "m1",
    employmentType: "full_time",
    basisOverride: null,
    workingDays: [1, 2, 3, 4, 5],
    contractedHours: 40,
    orgDayHours: 8,
    defaultLeaveDays: 28,
    leaveYearStartMonth: 1,
    leaveHoursOverride: null,
    rolledUpChanges: [],
    payPeriod: "monthly",
    startsOn: null,
    endsOn: null,
    contracts: [],
    bankHolidays: [],
    workedDays: [],
    requests: [],
    ...over,
  });

  it("fixed hours: hours and days, with what is left", () => {
    const b = holidayBalance(
      facts({
        requests: [
          {
            kind: "annual_leave",
            status: "approved",
            startsOn: "2026-06-01",
            endsOn: "2026-06-05",
            startTime: null,
            endTime: null,
            hoursPerDay: null,
          },
        ],
      }),
      "2026-12-09",
    );
    expect(b).toMatchObject({
      basis: "fixed",
      hasBalance: true,
      entitlementHours: 224,
      bookedHours: 40,
      pendingHours: 0,
      leftHours: 184,
      dayHours: 8,
      leftDays: 23,
      entitlementDays: 28,
      manual: false,
      from: "2026-01-01",
      to: "2026-12-31",
    });
  });

  it("days left are worked out from the exact hours, so they match the allowance when nothing is booked", () => {
    // 14.1166 h at 8 h a day is 1.7646 days. Rounding the hours first (14.12) and then
    // dividing gave 1.765 → 1.77 days left against an allowance of 1.76 days (e2e 09/12/2026).
    const b = holidayBalance(facts({ leaveHoursOverride: 14.1166 }), "2026-12-09");
    expect(b).toMatchObject({ leftHours: 14.12, entitlementDays: 1.76, leftDays: 1.76 });
  });

  it("a manager's figure in hours replaces the calculation", () => {
    const b = holidayBalance(facts({ leaveHoursOverride: 100 }), "2026-12-09");
    expect(b).toMatchObject({ entitlementHours: 100, manual: true, leftDays: 12.5 });
  });

  it("irregular hours accrue from approved timesheets; no normal day without contracted hours", () => {
    const b = holidayBalance(
      facts({
        employmentType: "casual",
        contractedHours: null,
        workingDays: null,
        workedDays: [{ date: "2026-03-02", minutes: 100 * 60 }],
      }),
      "2026-12-09",
    );
    expect(b).toMatchObject({
      basis: "irregular",
      hasBalance: true,
      entitlementHours: 12.07,
      leftHours: 12.07,
      dayHours: null,
      leftDays: null,
    });
  });

  it("irregular hours with rolled-up holiday pay have no balance", () => {
    const b = holidayBalance(
      facts({ employmentType: "casual", rolledUpChanges: [{ from: "2000-01-01", on: true }] }),
      "2026-12-09",
    );
    expect(b).toMatchObject({ basis: "irregular", hasBalance: false, reason: "rolled_up" });
  });

  it("agency workers have no balance", () => {
    const b = holidayBalance(facts({ employmentType: "agency" }), "2026-12-09");
    expect(b).toMatchObject({ basis: "agency", hasBalance: false, reason: "agency" });
  });

  it("does not calculate irregular accrual for a leave year that started before 01/04/2024", () => {
    const b = holidayBalance(
      facts({ employmentType: "casual", workedDays: [{ date: "2024-03-01", minutes: 600 }] }),
      "2024-03-10",
    );
    expect(b).toMatchObject({ hasBalance: false, reason: "before_rules" });
  });
});
