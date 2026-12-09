import { addDays } from "@/core/time";
import { leaveYear } from "./planning";

/**
 * Holiday entitlement by contract type (owner plan 09/12/2026, docs/superpowers/plans/
 * 2026-12-09-leave-by-contract.md). Balances are in hours, with days shown where the
 * person's normal day is known. Pure functions, unit-tested next to this file.
 *
 * Every figure is calculated by Taventra and must be checked with the payroll provider;
 * nothing here claims legal compliance.
 */

export type HolidayBasis = "fixed" | "irregular" | "agency";
export type PayPeriod = "weekly" | "monthly";

/** 5.6 weeks of statutory annual leave, capped at 28 days for fixed-hours workers. */
export const STATUTORY_WEEKS = 5.6;
export const STATUTORY_DAY_CAP = 28;
/** Irregular-hours and part-year workers accrue 12.07% of hours worked in each pay period. */
export const IRREGULAR_ACCRUAL_RATE = 0.1207;
/** The accrual rules apply to leave years starting on or after this date. */
export const IRREGULAR_RULES_FROM = "2024-04-01";

const round2 = (n: number) => Math.round(n * 100) / 100;
const isoWeekday = (date: string) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

/**
 * Agency workers are always "agency" (the agency pays their holiday). Otherwise a basis
 * set on the person wins; casual staff are irregular hours; everyone else has fixed hours.
 */
export function holidayBasis(
  employmentType: string | null,
  override: "fixed" | "irregular" | null,
): HolidayBasis {
  if (employmentType === "agency") return "agency";
  if (override) return override;
  return employmentType === "casual" ? "irregular" : "fixed";
}

/** Days worked in a normal week: the person's working days, or five when not set. */
export const daysPerWeek = (workingDays: number[] | null) =>
  workingDays && workingDays.length ? new Set(workingDays).size : 5;

/** A normal day's hours: contracted hours ÷ days a week, else the business's leave day hours. */
export function normalDayHours(input: {
  contractedHours: number | null;
  workingDays: number[] | null;
  orgDayHours: number | null;
}): number {
  if (input.contractedHours && input.contractedHours > 0)
    return round2(input.contractedHours / daysPerWeek(input.workingDays));
  return input.orgDayHours && input.orgDayHours > 0 ? input.orgDayHours : 8;
}

/**
 * Fixed hours: 5.6 weeks pro rata to the normal week, capped at 28 days. A business whose
 * full-time default is above 28 days keeps that extra, pro rata; a lower default never
 * reduces the statutory figure.
 */
export function fixedEntitlement(input: {
  daysPerWeek: number;
  dayHours: number;
  orgDefaultDays: number;
}): { days: number; hours: number } {
  const statutory = Math.min(STATUTORY_WEEKS * input.daysPerWeek, STATUTORY_DAY_CAP);
  const days = round2(statutory * Math.max(1, input.orgDefaultDays / STATUTORY_DAY_CAP));
  return { days, hours: round2(days * input.dayHours) };
}

/**
 * A pay period's accrual: a fraction of half an hour or more rounds up to the next whole
 * hour (owner's rule, after GOV.UK); a smaller fraction is kept, never rounded down.
 */
export function roundAccrual(hours: number): number {
  const whole = Math.floor(hours);
  return hours - whole >= 0.5 ? whole + 1 : round2(hours);
}

/** The start of the pay period a date falls in: Monday of its week, or the 1st of its month. */
export function periodStart(date: string, period: PayPeriod): string {
  return period === "weekly" ? addDays(date, 1 - isoWeekday(date)) : `${date.slice(0, 7)}-01`;
}

/**
 * Irregular-hours accrual from approved timesheet minutes per day: 12.07% of each pay
 * period's hours (rounded per period), capped for the year at 5.6 × the average week
 * worked (hours ÷ weeks with approved hours).
 */
export function accrueIrregular(input: {
  days: { date: string; minutes: number }[];
  period: PayPeriod;
}): {
  periods: { start: string; workedHours: number; accruedHours: number }[];
  accruedHours: number;
  capHours: number | null;
} {
  const byPeriod = new Map<string, number>();
  const weeks = new Set<string>();
  let total = 0;
  for (const d of input.days) {
    if (d.minutes <= 0) continue;
    const key = periodStart(d.date, input.period);
    byPeriod.set(key, (byPeriod.get(key) ?? 0) + d.minutes);
    weeks.add(periodStart(d.date, "weekly"));
    total += d.minutes;
  }
  const periods = [...byPeriod.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([start, minutes]) => {
      const workedHours = round2(minutes / 60);
      return {
        start,
        workedHours,
        accruedHours: roundAccrual((minutes / 60) * IRREGULAR_ACCRUAL_RATE),
      };
    });
  if (!periods.length) return { periods, accruedHours: 0, capHours: null };
  const capHours = round2(STATUTORY_WEEKS * (total / 60 / weeks.size));
  const sum = round2(periods.reduce((n, p) => n + p.accruedHours, 0));
  return { periods, accruedHours: Math.min(sum, capHours), capHours };
}

/**
 * Whether a day of leave counts: the person's working days when known; otherwise
 * weekdays, or every day of leave that falls only at a weekend (the old payroll rule).
 */
export function countsAsLeaveDay(
  date: string,
  workingDays: number[] | null,
  startsOn: string,
  endsOn: string,
): boolean {
  if (workingDays && workingDays.length) return workingDays.includes(isoWeekday(date));
  if (isoWeekday(date) < 6) return true;
  for (let d = startsOn; d <= endsOn; d = addDays(d, 1)) if (isoWeekday(d) < 6) return false;
  return true;
}

export type TakenRequest = {
  /** annual_leave for types that use the allowance; anything else is ignored. */
  kind: string;
  status: string;
  startsOn: string;
  endsOn: string;
  startTime: string | null;
  endTime: string | null;
  /** Hours each day counts for when a manager recorded them; null: the normal day. */
  hoursPerDay: number | null;
  /** The bank holiday type: its days count even on a bank holiday. */
  bankHolidayType?: boolean;
};

const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/**
 * Hours of allowance leave booked (approved) and requested (waiting or asked about) in the
 * leave year: only the person's working days, never a bank holiday unless the leave is the
 * bank holiday type; part days count their own hours.
 */
export function leaveTaken(input: {
  year: { from: string; to: string };
  workingDays: number[] | null;
  bankHolidays: Set<string>;
  dayHours: number;
  requests: TakenRequest[];
}): { bookedHours: number; pendingHours: number } {
  let booked = 0;
  let pending = 0;
  for (const r of input.requests) {
    if (r.kind !== "annual_leave") continue;
    const isBooked = r.status === "approved";
    const isPending = r.status === "pending" || r.status === "clarification_requested";
    if (!isBooked && !isPending) continue;
    const perDay =
      r.startTime && r.endTime
        ? Math.max(0, minutesOf(r.endTime) - minutesOf(r.startTime)) / 60
        : (r.hoursPerDay ?? input.dayHours);
    const from = r.startsOn > input.year.from ? r.startsOn : input.year.from;
    const to = r.endsOn < input.year.to ? r.endsOn : input.year.to;
    let hours = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (!countsAsLeaveDay(d, input.workingDays, r.startsOn, r.endsOn)) continue;
      if (input.bankHolidays.has(d) && !r.bankHolidayType) continue;
      hours += perDay;
    }
    if (isBooked) booked += hours;
    else pending += hours;
  }
  return { bookedHours: round2(booked), pendingHours: round2(pending) };
}

/** What the database returns for one person (public.leave_entitlement_facts). */
export type EntitlementFacts = {
  membershipId: string;
  employmentType: string | null;
  basisOverride: "fixed" | "irregular" | null;
  workingDays: number[] | null;
  contractedHours: number | null;
  orgDayHours: number | null;
  defaultLeaveDays: number;
  leaveYearStartMonth: number;
  leaveHoursOverride: number | null;
  rolledUp: boolean;
  payPeriod: PayPeriod;
  bankHolidays: string[];
  /** Approved timesheet minutes per day in the leave year (irregular hours only). */
  workedDays: { date: string; minutes: number }[];
  requests: TakenRequest[];
};

export type HolidayBalance =
  | {
      basis: HolidayBasis;
      hasBalance: false;
      reason: "agency" | "rolled_up" | "before_rules";
      from: string;
      to: string;
    }
  | {
      basis: HolidayBasis;
      hasBalance: true;
      from: string;
      to: string;
      /** A manager set the entitlement by hand. */
      manual: boolean;
      entitlementHours: number;
      bookedHours: number;
      pendingHours: number;
      leftHours: number;
      /** A normal day's hours; null when the person has no normal day (irregular hours). */
      dayHours: number | null;
      entitlementDays: number | null;
      bookedDays: number | null;
      pendingDays: number | null;
      leftDays: number | null;
      /** Irregular hours: hours worked on approved timesheets so far this leave year. */
      workedHours: number | null;
    };

/** The person's holiday balance for the leave year containing `today`. */
export function holidayBalance(f: EntitlementFacts, today: string): HolidayBalance {
  const basis = holidayBasis(f.employmentType, f.basisOverride);
  const { from, to } = leaveYear(today, f.leaveYearStartMonth);
  if (basis === "agency") return { basis, hasBalance: false, reason: "agency", from, to };
  if (basis === "irregular" && f.rolledUp)
    return { basis, hasBalance: false, reason: "rolled_up", from, to };
  if (basis === "irregular" && from < IRREGULAR_RULES_FROM && f.leaveHoursOverride === null)
    return { basis, hasBalance: false, reason: "before_rules", from, to };

  const knownDay = basis === "fixed" || Boolean(f.contractedHours && f.contractedHours > 0);
  const dayHours = normalDayHours(f);
  let entitlementHours: number;
  let workedHours: number | null = null;
  if (basis === "fixed") {
    entitlementHours = fixedEntitlement({
      daysPerWeek: daysPerWeek(f.workingDays),
      dayHours,
      orgDefaultDays: f.defaultLeaveDays,
    }).hours;
  } else {
    const inYear = f.workedDays.filter((d) => d.date >= from && d.date <= to && d.date <= today);
    entitlementHours = accrueIrregular({ days: inYear, period: f.payPeriod }).accruedHours;
    workedHours = round2(inYear.reduce((n, d) => n + d.minutes, 0) / 60);
  }
  const manual = f.leaveHoursOverride !== null;
  if (manual) entitlementHours = f.leaveHoursOverride!;
  const taken = leaveTaken({
    year: { from, to },
    workingDays: f.workingDays,
    bankHolidays: new Set(f.bankHolidays),
    dayHours,
    requests: f.requests,
  });
  const leftHours = round2(entitlementHours - taken.bookedHours);
  const asDays = (h: number) => (knownDay ? round2(h / dayHours) : null);
  return {
    basis,
    hasBalance: true,
    from,
    to,
    manual,
    entitlementHours: round2(entitlementHours),
    bookedHours: taken.bookedHours,
    pendingHours: taken.pendingHours,
    leftHours,
    dayHours: knownDay ? dayHours : null,
    entitlementDays: asDays(entitlementHours),
    bookedDays: asDays(taken.bookedHours),
    pendingDays: asDays(taken.pendingHours),
    leftDays: asDays(leftHours),
    workedHours,
  };
}
