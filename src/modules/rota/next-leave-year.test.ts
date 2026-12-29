import { describe, expect, it, vi } from "vitest";
import { toFacts } from "./entitlement-data";
import { holidayBalance, leaveYearNote, type EntitlementFacts } from "./entitlement";

vi.mock("server-only", () => ({}));

const later = (startsOn: string, endsOn: string, status = "pending") => ({
  kind: "annual_leave",
  status,
  startsOn,
  endsOn,
  startTime: null,
  endTime: null,
  hoursPerDay: null,
});
const facts = (over: Partial<EntitlementFacts> = {}): EntitlementFacts => ({
  membershipId: "m",
  employmentType: null,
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
const balance = (over: Partial<EntitlementFacts>, today = "2026-12-29") => {
  const b = holidayBalance(facts(over), today);
  if (!b.hasBalance) throw new Error("expected a balance");
  return b;
};

describe("leave in the next leave year", () => {
  it("is counted there, and leaves this year's figures alone", () => {
    const b = balance({
      laterRequests: [
        later("2027-02-01", "2027-02-02"),
        later("2027-03-01", "2027-03-01", "approved"),
      ],
    });
    expect([b.bookedHours, b.pendingHours]).toEqual([0, 0]);
    expect(b.nextYear).toEqual({
      from: "2027-01-01",
      to: "2027-12-31",
      bookedHours: 8,
      pendingHours: 16,
      bookedDays: 1,
      pendingDays: 2,
    });
  });

  it("splits leave across the end of the year between the two", () => {
    // Wed 30/12 to Mon 04/01: two working days this year, two next year.
    const over = later("2026-12-30", "2027-01-04", "approved");
    const b = balance({ requests: [over], laterRequests: [over] });
    expect([b.bookedDays, b.nextYear?.bookedDays]).toEqual([2, 2]);
  });

  it("follows a leave year that starts in April", () => {
    const b = balance({
      leaveYearStartMonth: 4,
      laterRequests: [later("2027-04-01", "2027-04-01")],
    });
    expect([b.nextYear?.from, b.nextYear?.pendingDays]).toEqual(["2027-04-01", 1]);
  });

  it("is nothing when there is no such leave, and when the database does not send it yet", () => {
    expect(balance({}).nextYear).toBeNull();
    expect(
      balance({ laterRequests: [later("2027-02-06", "2027-02-07", "declined")] }).nextYear,
    ).toBeNull();
  });

  it("is read from the database's facts", () => {
    const raw = {
      ...facts(),
      laterRequests: [{ ...later("2027-02-01", "2027-02-01"), hoursPerDay: "4" }],
    };
    expect(toFacts(raw as never).laterRequests?.[0]?.hoursPerDay).toBe(4);
    expect(toFacts(facts() as never).laterRequests).toEqual([]);
  });
});

describe("which leave year a request counts towards", () => {
  const year = { from: "2026-01-01", to: "2026-12-31" };
  it("says nothing about leave in this year", () => {
    expect(leaveYearNote({ startsOn: "2026-12-30", endsOn: "2026-12-31" }, year)).toBeNull();
  });
  it("names the year for leave in a later one", () => {
    expect(leaveYearNote({ startsOn: "2027-02-01", endsOn: "2027-02-02" }, year)).toEqual({
      part: "all",
      from: "2027-01-01",
    });
    expect(
      leaveYearNote(
        { startsOn: "2028-05-01", endsOn: "2028-05-01" },
        { from: "2026-04-01", to: "2027-03-31" },
      ),
    ).toEqual({ part: "all", from: "2028-04-01" });
  });
  it("says so when only the last days are in the next one", () => {
    expect(leaveYearNote({ startsOn: "2026-12-30", endsOn: "2027-01-04" }, year)).toEqual({
      part: "some",
      from: "2027-01-01",
    });
  });
});
