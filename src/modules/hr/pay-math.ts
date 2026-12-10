// Budget-only pay arithmetic (owner approval 10/12/2026). The agreed salary is what the person
// is paid; these figures cost salaried staff in budgets and reports. Matches
// private.cost_rate_on() and payroll_export.salary_period_pence in SQL.

/** Hourly equivalent of a yearly salary: yearly ÷ 52 ÷ contracted weekly hours, to the penny. */
export function salaryHourlyPence(yearPence: number, weeklyHours: number | null): number | null {
  if (weeklyHours === null || !(weeklyHours > 0)) return null;
  return Math.round(yearPence / 52 / weeklyHours);
}

/** Salary for one pay period: a twelfth for monthly pay, a fifty-second for weekly pay. */
export function salaryForPeriodPence(yearPence: number, period: "weekly" | "monthly"): number {
  return Math.round(yearPence / (period === "weekly" ? 52 : 12));
}
