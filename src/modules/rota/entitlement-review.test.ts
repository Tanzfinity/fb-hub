import { describe, expect, it } from "vitest";
import { holidayBalance, leaveTaken, roundAccrual, type EntitlementFacts } from "./entitlement";

/**
 * Review C fixes (10/12/2026): bank holidays (I7), starters, leavers and contract changes (I6),
 * dated rolled-up holiday pay (I5) and accrual rounding (minor 12). Written before the fix.
 */

const leave = (over: Partial<EntitlementFacts["requests"][number]> = {}) => ({
  kind: "annual_leave",
  status: "approved",
  startsOn: "2026-06-01",
  endsOn: "2026-06-05",
  startTime: null,
  endTime: null,
  hoursPerDay: null,
  ...over,
});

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

describe("I7: one rule for bank holidays", () => {
  const year = { from: "2026-01-01", to: "2026-12-31" };

  it("a bank holiday on a normal working day inside booked holiday uses balance", () => {
    // Mon 31/08/2026 (summer bank holiday) to Fri 04/09/2026, Monday to Friday, 8 h a day.
    const r = leaveTaken({
      year,
      workingDays: [1, 2, 3, 4, 5],
      dayHours: 8,
      requests: [leave({ startsOn: "2026-08-31", endsOn: "2026-09-04" })],
    });
    expect(r.bookedHours).toBe(40);
  });

  it("a bank holiday on a day the person does not work uses nothing", () => {
    // Works Tuesday to Saturday: the bank holiday Monday is not a working day.
    const r = leaveTaken({
      year,
      workingDays: [2, 3, 4, 5, 6],
      dayHours: 8,
      requests: [leave({ startsOn: "2026-08-31", endsOn: "2026-09-05" })],
    });
    expect(r.bookedHours).toBe(40);
  });
});

describe("I6: starters, leavers and contract changes are pro rata", () => {
  it("a starter mid-year gets the part of the year they are employed", () => {
    const b = holidayBalance(facts({ startsOn: "2026-07-01" }), "2026-12-09");
    // 224 h × 184/365 days
    expect(b).toMatchObject({ hasBalance: true });
    if (b.hasBalance) expect(b.entitlementHours).toBeCloseTo((224 * 184) / 365, 2);
  });

  it("a leaver gets the part of the year up to their last day", () => {
    const b = holidayBalance(facts({ endsOn: "2026-03-31" }), "2026-03-15");
    if (!b.hasBalance) throw new Error("expected a balance");
    expect(b.entitlementHours).toBeCloseTo((224 * 90) / 365, 2);
  });

  it("splits the year at a contract change and values past leave at the old contract", () => {
    const b = holidayBalance(
      facts({
        contractedHours: 20,
        contracts: [
          {
            from: "1900-01-01",
            contractedHours: 40,
            workingDays: [1, 2, 3, 4, 5],
            basisOverride: null,
          },
          {
            from: "2026-07-01",
            contractedHours: 20,
            workingDays: [1, 2, 3, 4, 5],
            basisOverride: null,
          },
        ],
        requests: [leave({ startsOn: "2026-02-02", endsOn: "2026-02-13" })],
      }),
      "2026-12-09",
    );
    if (!b.hasBalance) throw new Error("expected a balance");
    const entitlement = (224 * 181) / 365 + (112 * 184) / 365;
    expect(b.entitlementHours).toBeCloseTo(entitlement, 2);
    // Ten working days in February at the 8-hour day in force then.
    expect(b.bookedHours).toBe(80);
    expect(b.leftHours).toBeCloseTo(entitlement - 80, 2);
    // Days use today's normal day (4 h).
    expect(b.dayHours).toBe(4);
  });

  it("someone who has left before the year starts has nothing", () => {
    const b = holidayBalance(facts({ endsOn: "2025-12-31" }), "2026-01-10");
    if (!b.hasBalance) throw new Error("expected a balance");
    expect(b.entitlementHours).toBe(0);
  });
});

describe("I5: rolled-up holiday pay is dated", () => {
  const casual = {
    employmentType: "casual",
    contractedHours: null,
    workingDays: null,
    workedDays: [
      { date: "2026-03-02", minutes: 100 * 60 },
      { date: "2026-08-03", minutes: 100 * 60 },
    ],
  } satisfies Partial<EntitlementFacts>;

  it("switching it on keeps the balance built up before", () => {
    const b = holidayBalance(
      facts({ ...casual, rolledUpChanges: [{ from: "2026-07-01", on: true }] }),
      "2026-12-09",
    );
    expect(b).toMatchObject({ hasBalance: true, entitlementHours: 12.07 });
  });

  it("switching it off mid-year: hours already paid rolled-up build no balance", () => {
    const b = holidayBalance(
      facts({
        ...casual,
        rolledUpChanges: [
          { from: "2000-01-01", on: true },
          { from: "2026-07-01", on: false },
        ],
      }),
      "2026-12-09",
    );
    expect(b).toMatchObject({ hasBalance: true, entitlementHours: 12.07 });
  });

  it("on for the whole year with nothing built up: no balance", () => {
    const b = holidayBalance(
      facts({ ...casual, rolledUpChanges: [{ from: "2000-01-01", on: true }] }),
      "2026-12-09",
    );
    expect(b).toMatchObject({ hasBalance: false, reason: "rolled_up" });
  });

  it("a change dated in the future does not apply yet", () => {
    const b = holidayBalance(
      facts({ ...casual, rolledUpChanges: [{ from: "2027-01-01", on: true }] }),
      "2026-12-09",
    );
    expect(b).toMatchObject({ hasBalance: true, entitlementHours: 24.14 });
  });
});

describe("minor 12: a fraction under half an hour never rounds up to half", () => {
  it("1,242 minutes at 12.07% stays under 2.5 hours", () => {
    const h = roundAccrual(((1242 / 60) * 0.1207) as number);
    expect(h).toBeLessThan(2.5);
    expect(h).toBeGreaterThanOrEqual((1242 / 60) * 0.1207);
  });
});
