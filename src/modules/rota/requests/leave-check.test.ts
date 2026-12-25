import { describe, expect, it } from "vitest";
import type { EntitlementFacts } from "@/modules/rota/entitlement";
import { allowanceAfter } from "./leave-check";

const request = {
  kind: "annual_leave",
  status: "pending",
  startsOn: "2027-03-01",
  endsOn: "2027-03-05",
  startTime: null,
  endTime: null,
  hoursPerDay: null,
};
const facts = (over: Partial<EntitlementFacts> = {}): EntitlementFacts => ({
  membershipId: "m",
  employmentType: null,
  basisOverride: null,
  workingDays: [1, 2, 3, 4, 5],
  contractedHours: 40,
  orgDayHours: 8,
  defaultLeaveDays: 28,
  leaveYearStartMonth: 1,
  leaveHoursOverride: 48,
  rolledUpChanges: [],
  payPeriod: "monthly",
  startsOn: null,
  endsOn: null,
  contracts: [],
  bankHolidays: [],
  workedDays: [],
  requests: [request],
  ...over,
});

describe("the holiday left after approving a request", () => {
  it("takes this request off what is left, and leaves other waiting requests alone", () => {
    const other = { ...request, startsOn: "2027-06-07", endsOn: "2027-06-07" };
    expect(allowanceAfter(facts({ requests: [request, other] }), request, "2027-01-10")).toEqual({
      state: "left",
      hours: 8,
      days: 1,
    });
  });

  it("goes below zero when the request is more than what is left", () => {
    expect(allowanceAfter(facts({ leaveHoursOverride: 24 }), request, "2027-01-10")).toEqual({
      state: "left",
      hours: -16,
      days: -2,
    });
  });

  it("says when the leave is in the next leave year, where today's allowance does not count", () => {
    expect(allowanceAfter(facts({ requests: [] }), request, "2026-12-28")).toEqual({
      state: "next_year",
    });
  });

  it("says nothing for someone with no balance", () => {
    expect(allowanceAfter(facts({ employmentType: "agency" }), request, "2027-01-10")).toBeNull();
  });
});
