import { describe, expect, it } from "vitest";
import {
  change,
  daysIn,
  foodSafetyMeasures,
  labourMeasures,
  previousPeriod,
  sumFoodSafety,
  sumLabour,
  withActualSales,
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

describe("actual sales in the labour figures", () => {
  const sale = (location_id: string, day: string, net_pence: number, covers: number | null) => ({
    location_id,
    day,
    stream: "food_drink",
    net_pence,
    covers,
    transactions: null,
    sources: ["manual"],
    typed_ignored: false,
  });

  it("adds each property's takings, covers and days with figures", () => {
    const [a, b] = withActualSales(
      [labour({ location_id: "a" }), labour({ location_id: "b" })],
      [
        sale("a", "2026-12-14", 100_000, 50),
        sale("a", "2026-12-14", 20_000, null),
        sale("a", "2026-12-15", 30_000, 10),
      ],
    );
    expect(a.actual_sales_pence).toBe(150_000);
    expect(a.actual_covers).toBe(60);
    expect(a.actual_days).toBe(2);
    expect(b.actual_sales_pence).toBeNull();
    expect(b.actual_days).toBe(0);
  });

  it("uses actual sales over the forecast for labour % and sales per hour", () => {
    const row = labour({
      planned_minutes: 600,
      forecast_sales_pence: 50_000,
      actual_sales_pence: 100_000,
      actual_covers: 40,
      actual_days: 2,
    });
    const m = labourMeasures(row, 25_000);
    expect(m.salesBasis).toBe("actual");
    expect(m.labourPercent).toBe(25);
    expect(m.salesPerHourPence).toBe(10_000);
    expect(m.coversPerHour).toBe(4);
  });

  it("falls back to the forecast, labelled, when there are no takings", () => {
    const m = labourMeasures(labour({ planned_minutes: 600, forecast_sales_pence: 50_000 }), 5_000);
    expect(m.salesBasis).toBe("forecast");
    expect(m.labourPercent).toBe(10);
    expect(labourMeasures(labour({})).salesBasis).toBeNull();
  });

  it("totals keep unknown takings unknown", () => {
    const t = sumLabour([
      labour({ actual_sales_pence: 100, actual_covers: 2, actual_days: 1 }),
      labour({}),
    ]);
    expect(t.actual_sales_pence).toBe(100);
    expect(t.actual_covers).toBe(2);
    expect(t.actual_days).toBe(1);
    expect(sumLabour([labour({})]).actual_sales_pence).toBeNull();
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

describe("sumLabour with budgets the person may not see", () => {
  it("leaves the budget and forecast out when one property's are hidden", () => {
    const t = sumLabour([
      labour({ planned_minutes: 60, budget_hours: 10, forecast_covers: 5, property_totals: true }),
      labour({ planned_minutes: 60, property_totals: false }),
    ]);
    expect(t.property_totals).toBe(false);
    expect(t.budget_hours).toBeNull();
    expect(t.forecast_covers).toBeNull();
    expect(t.planned_minutes).toBe(120);
  });

  it("treats a database without the flag as before", () => {
    const t = sumLabour([labour({ budget_hours: 10 })]);
    expect(t.property_totals).toBe(true);
    expect(t.budget_hours).toBe(10);
  });
});
