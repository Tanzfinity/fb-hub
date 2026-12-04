import { describe, expect, it } from "vitest";
import {
  change,
  daysIn,
  foodSafetyMeasures,
  labourMeasures,
  previousPeriod,
  sumFoodSafety,
  sumLabour,
  type FoodSafetyRow,
  type LabourRow,
} from "./insights";

const labour = (o: Partial<LabourRow>): LabourRow => ({
  location_id: "a",
  name: "A",
  planned_minutes: 0,
  training_minutes: 0,
  open_shifts: 0,
  worked_minutes: null,
  budget_hours: null,
  budget_cost_pence: null,
  forecast_covers: null,
  forecast_sales_pence: null,
  forecast_days: 0,
  ...o,
});

const fs = (o: Partial<FoodSafetyRow>): FoodSafetyRow => ({
  location_id: "a",
  name: "A",
  readings: 0,
  out_of_range: 0,
  equipment_days: 0,
  equipment_days_logged: 0,
  cleaning_due: 0,
  cleaning_done: 0,
  cleaning_late: 0,
  cleaning_missed: 0,
  deliveries: 0,
  deliveries_rejected: 0,
  deliveries_with_issue: 0,
  incidents: 0,
  incidents_open: 0,
  actions_opened: 0,
  actions_resolved: 0,
  actions_median_hours: null,
  ...o,
});

describe("report periods", () => {
  it("counts days and finds the previous period of the same length", () => {
    expect(daysIn("2026-11-01", "2026-11-07")).toBe(7);
    // Across the change from British Summer Time.
    expect(daysIn("2026-10-20", "2026-10-30")).toBe(11);
    expect(previousPeriod("2026-11-08", "2026-11-14")).toEqual({
      from: "2026-11-01",
      to: "2026-11-07",
    });
    expect(previousPeriod("2026-12-04", "2026-12-04")).toEqual({
      from: "2026-12-03",
      to: "2026-12-03",
    });
  });

  it("says whether a change is better or worse", () => {
    expect(change(90, 80, "up")).toEqual({ delta: 10, tone: "good" });
    expect(change(5, 2, "down")).toEqual({ delta: 3, tone: "bad" });
    expect(change(4, 4, "down")).toEqual({ delta: 0, tone: "same" });
    expect(change(12.25, 10, "neutral")).toEqual({ delta: 2.3, tone: "neutral" });
    expect(change(null, 4, "up")).toBeNull();
    expect(change(3, null, "up")).toBeNull();
  });
});

describe("labour measures", () => {
  it("compares rota, clocked and budget hours and sales per labour hour", () => {
    const m = labourMeasures(
      labour({
        planned_minutes: 6000, // 100 h
        worked_minutes: 5400, // 90 h
        budget_hours: 80,
        budget_cost_pence: 120_000,
        forecast_covers: 450,
        forecast_sales_pence: 900_000,
      }),
      108_000,
    );
    expect(m.plannedHours).toBe(100);
    expect(m.workedHours).toBe(90);
    expect(m.plannedVsBudget).toBe(125);
    expect(m.workedVsPlanned).toBe(90);
    expect(m.usesWorked).toBe(true);
    expect(m.salesPerHourPence).toBe(10_000);
    expect(m.coversPerHour).toBe(5);
    expect(m.labourPercent).toBe(12);
    expect(m.costVsBudget).toBe(90);
  });

  it("falls back to rota hours and leaves unknowns empty", () => {
    const m = labourMeasures(labour({ planned_minutes: 600, forecast_sales_pence: 50_000 }));
    expect(m.workedHours).toBeNull();
    expect(m.usesWorked).toBe(false);
    expect(m.salesPerHourPence).toBe(5_000);
    expect(m.plannedVsBudget).toBeNull();
    expect(m.labourPercent).toBeNull();
    expect(labourMeasures(labour({}), 100).labourPercent).toBeNull(); // no sales
    expect(labourMeasures(labour({})).salesPerHourPence).toBeNull();
  });

  it("adds properties together, keeping unknown as unknown", () => {
    const t = sumLabour([
      labour({ planned_minutes: 60, worked_minutes: 30, budget_hours: 2 }),
      labour({ planned_minutes: 120, forecast_days: 3 }),
    ]);
    expect(t.planned_minutes).toBe(180);
    expect(t.worked_minutes).toBe(30);
    expect(t.budget_hours).toBe(2);
    // Floating-point sums are rounded to one decimal place.
    expect(
      sumLabour([labour({ budget_hours: 1980.6 }), labour({ budget_hours: 0.1 })]).budget_hours,
    ).toBe(1980.7);
    expect(t.forecast_sales_pence).toBeNull();
    expect(t.forecast_days).toBe(3);
  });
});

describe("food safety measures", () => {
  it("works out logging, out of range and cleaning rates", () => {
    const m = foodSafetyMeasures(
      fs({
        readings: 50,
        out_of_range: 5,
        equipment_days: 40,
        equipment_days_logged: 30,
        cleaning_due: 20,
        cleaning_done: 15,
        cleaning_late: 3,
        cleaning_missed: 2,
        deliveries_rejected: 1,
        deliveries_with_issue: 2,
      }),
    );
    expect(m).toEqual({
      loggedPercent: 75,
      outOfRangePercent: 10,
      cleaningPercent: 90,
      cleaningOnTimePercent: 75,
      deliveryIssues: 3,
    });
    expect(foodSafetyMeasures(fs({})).cleaningPercent).toBeNull();
  });

  it("keeps a median only for a single property", () => {
    expect(sumFoodSafety([fs({ actions_median_hours: 4 })]).actions_median_hours).toBe(4);
    const two = sumFoodSafety([
      fs({ readings: 2, actions_median_hours: 4 }),
      fs({ readings: 3, actions_median_hours: 8 }),
    ]);
    expect(two.readings).toBe(5);
    expect(two.actions_median_hours).toBeNull();
  });
});
