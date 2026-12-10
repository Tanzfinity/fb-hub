import { describe, expect, it } from "vitest";
import { salaryForPeriodPence, salaryHourlyPence } from "./pay-math";

describe("salaryHourlyPence", () => {
  it("divides the yearly salary by 52 and the contracted weekly hours", () => {
    expect(salaryHourlyPence(3_120_000, 40)).toBe(1500);
  });
  it("gives no rate without contracted hours", () => {
    expect(salaryHourlyPence(3_120_000, 0)).toBeNull();
    expect(salaryHourlyPence(3_120_000, null)).toBeNull();
  });
  it("rounds to the penny", () => {
    expect(salaryHourlyPence(2_500_000, 37.5)).toBe(1282);
  });
});

describe("salaryForPeriodPence", () => {
  it("gives a twelfth for monthly pay and a fifty-second for weekly pay", () => {
    expect(salaryForPeriodPence(3_120_000, "monthly")).toBe(260_000);
    expect(salaryForPeriodPence(3_120_000, "weekly")).toBe(60_000);
  });
});
