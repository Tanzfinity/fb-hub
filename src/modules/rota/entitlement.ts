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
  if (hours - whole >= 0.5) return whole + 1;
  // Kept to four decimals, rounded up, so it never falls below the figure or reaches half.
  return Math.max(0, Math.ceil(hours * 10_000 - 1e-6) / 10_000);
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
  const sum = Math.round(periods.reduce((n, p) => n + p.accruedHours, 0) * 10_000) / 10_000;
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
  /** The bank holiday type (kept for information; bank holidays follow the normal rule). */
  bankHolidayType?: boolean;
};

const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** The contract in force on a date: its working days and normal day's hours. */
export type DayContract = { workingDays: number[] | null; dayHours: number };

/**
 * Hours of allowance leave booked (approved) and requested (waiting or asked about) in the
 * leave year. One rule for every day, bank holidays included (review C, I7): a day counts
 * when it is one of the person's normal working days under the contract in force that day,
 * at that contract's normal day (part days count their own hours). A bank holiday on a
 * working day inside a holiday therefore uses balance, exactly as payroll pays it once; a
 * bank holiday on a day they do not work uses nothing.
 */
export function leaveTaken(input: {
  year: { from: string; to: string };
  workingDays: number[] | null;
  dayHours: number;
  requests: TakenRequest[];
  /** The contract on a date, when it changed during the year; else the fields above. */
  contractOn?: (date: string) => DayContract;
}): { bookedHours: number; pendingHours: number } {
  const on =
    input.contractOn ??
    (() => ({ workingDays: input.workingDays, dayHours: input.dayHours }) as DayContract);
  let booked = 0;
  let pending = 0;
  for (const r of input.requests) {
    if (r.kind !== "annual_leave") continue;
    const isBooked = r.status === "approved";
    const isPending = r.status === "pending" || r.status === "clarification_requested";
    if (!isBooked && !isPending) continue;
    const partDay =
      r.startTime && r.endTime
        ? Math.max(0, minutesOf(r.endTime) - minutesOf(r.startTime)) / 60
        : r.hoursPerDay;
    const from = r.startsOn > input.year.from ? r.startsOn : input.year.from;
    const to = r.endsOn < input.year.to ? r.endsOn : input.year.to;
    let hours = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const c = on(d);
      if (!countsAsLeaveDay(d, c.workingDays, r.startsOn, r.endsOn)) continue;
      hours += partDay ?? c.dayHours;
    }
    if (isBooked) booked += hours;
    else pending += hours;
  }
  return { bookedHours: round2(booked), pendingHours: round2(pending) };
}

/** A contract as recorded from a date (rota_contract_history). */
export type ContractPeriod = {
  from: string;
  contractedHours: number | null;
  workingDays: number[] | null;
  basisOverride: "fixed" | "irregular" | null;
};

/** What the database returns for one person (public.leave_entitlement_facts). */
export type EntitlementFacts = {
  membershipId: string;
  employmentType: string | null;
  /** Today's contract (used when no dated contracts are given). */
  basisOverride: "fixed" | "irregular" | null;
  workingDays: number[] | null;
  contractedHours: number | null;
  orgDayHours: number | null;
  defaultLeaveDays: number;
  leaveYearStartMonth: number;
  leaveHoursOverride: number | null;
  /** Rolled-up holiday pay switched on or off from a pay period's first day. */
  rolledUpChanges: { from: string; on: boolean }[];
  payPeriod: PayPeriod;
  /** Employment dates (memberships.starts_on / ends_on). */
  startsOn: string | null;
  endsOn: string | null;
  /** Dated contracts, oldest first; empty: today's contract applies all year. */
  contracts: ContractPeriod[];
  bankHolidays: string[];
  /** Approved timesheet minutes per day in the leave year (irregular hours only). */
  workedDays: { date: string; minutes: number }[];
  requests: TakenRequest[];
  /** Holiday asked for or booked in the next leave year: counted there, never in this one. */
  laterRequests?: TakenRequest[];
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
      /** Rolled-up holiday pay is on today; this is the balance built up before it. */
      rolledUp: boolean;
      /** Holiday already asked for or booked in the next leave year; null when there is none. */
      nextYear: NextYearLeave | null;
    };

export type NextYearLeave = {
  from: string;
  to: string;
  bookedHours: number;
  pendingHours: number;
  bookedDays: number | null;
  pendingDays: number | null;
};

/** Which later leave year a request counts towards: all of it, or only its last days. */
export function leaveYearNote(
  r: { startsOn: string; endsOn: string },
  year: { from: string; to: string },
): { part: "all" | "some"; from: string } | null {
  if (r.endsOn <= year.to) return null;
  if (r.startsOn <= year.to) return { part: "some", from: addDays(year.to, 1) };
  return { part: "all", from: leaveYear(r.startsOn, Number(year.from.slice(5, 7))).from };
}

/** Whether rolled-up holiday pay applies on a date (the latest change on or before it). */
export function rolledUpOn(changes: { from: string; on: boolean }[], date: string): boolean {
  let on = false;
  let at = "";
  for (const c of changes) if (c.from <= date && c.from >= at) [on, at] = [c.on, c.from];
  return on;
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

/** The person's holiday balance for the leave year containing `today`. */
export function holidayBalance(f: EntitlementFacts, today: string): HolidayBalance {
  const { from, to } = leaveYear(today, f.leaveYearStartMonth);
  const contracts: ContractPeriod[] = f.contracts.length
    ? [...f.contracts].sort((a, b) => a.from.localeCompare(b.from))
    : [
        {
          from: "0000-01-01",
          contractedHours: f.contractedHours,
          workingDays: f.workingDays,
          basisOverride: f.basisOverride,
        },
      ];
  const contractAt = (date: string) => {
    let c = contracts[0]!;
    for (const x of contracts) if (x.from <= date) c = x;
    return c;
  };
  const dayOf = (c: ContractPeriod) =>
    normalDayHours({
      contractedHours: c.contractedHours,
      workingDays: c.workingDays,
      orgDayHours: f.orgDayHours,
    });
  const basisOf = (c: ContractPeriod) => holidayBasis(f.employmentType, c.basisOverride);

  const now = contractAt(today);
  const basis = basisOf(now);
  if (basis === "agency") return { basis, hasBalance: false, reason: "agency", from, to };
  if (basis === "irregular" && from < IRREGULAR_RULES_FROM && f.leaveHoursOverride === null)
    return { basis, hasBalance: false, reason: "before_rules", from, to };

  // Employed part of the year, split at each contract change (review C, I6).
  const eFrom = f.startsOn && f.startsOn > from ? f.startsOn : from;
  const eTo = f.endsOn && f.endsOn < to ? f.endsOn : to;
  const yearDays = daysBetween(from, to);
  let fixedHours = 0;
  const irregularDays: { date: string; minutes: number }[] = [];
  let anyIrregular = false;
  if (eFrom <= eTo) {
    const starts = [eFrom, ...contracts.map((c) => c.from).filter((d) => d > eFrom && d <= eTo)];
    starts.forEach((s, i) => {
      const end = i + 1 < starts.length ? addDays(starts[i + 1]!, -1) : eTo;
      const c = contractAt(s);
      const b = basisOf(c);
      if (b === "fixed") {
        const annual = fixedEntitlement({
          daysPerWeek: daysPerWeek(c.workingDays),
          dayHours: dayOf(c),
          orgDefaultDays: f.defaultLeaveDays,
        }).hours;
        fixedHours += (annual * daysBetween(s, end)) / yearDays;
      } else if (b === "irregular") {
        anyIrregular = true;
        // Hours worked while rolled-up holiday pay was off build up a balance (I5).
        for (const d of f.workedDays)
          if (
            d.date >= s &&
            d.date <= end &&
            d.date <= today &&
            !rolledUpOn(f.rolledUpChanges, periodStart(d.date, f.payPeriod))
          )
            irregularDays.push(d);
      }
    });
  }
  const accrued = accrueIrregular({ days: irregularDays, period: f.payPeriod }).accruedHours;
  let entitlementHours = fixedHours + accrued;
  const rolledUp = basis === "irregular" && rolledUpOn(f.rolledUpChanges, today);
  const manual = f.leaveHoursOverride !== null;
  if (manual) entitlementHours = f.leaveHoursOverride!;
  if (rolledUp && !manual && entitlementHours <= 0)
    return { basis, hasBalance: false, reason: "rolled_up", from, to };

  const knownDay = basis === "fixed" || Boolean(now.contractedHours && now.contractedHours > 0);
  const dayHours = dayOf(now);
  const takenIn = (year: { from: string; to: string }, requests: TakenRequest[]) =>
    leaveTaken({
      year,
      workingDays: now.workingDays,
      dayHours,
      requests,
      contractOn: (d) => {
        const c = contractAt(d);
        return { workingDays: c.workingDays, dayHours: dayOf(c) };
      },
    });
  const taken = takenIn({ from, to }, f.requests);
  const next = leaveYear(addDays(to, 1), f.leaveYearStartMonth);
  const later = takenIn(next, f.laterRequests ?? []);
  // Days come from the exact hours, never from already-rounded ones (rounding twice made
  // "days left" differ from the allowance by 0.01).
  const leftExact = entitlementHours - taken.bookedHours;
  const leftHours = round2(leftExact);
  const asDays = (h: number) => (knownDay ? round2(h / dayHours) : null);
  const inYear = f.workedDays.filter((d) => d.date >= from && d.date <= to && d.date <= today);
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
    leftDays: asDays(leftExact),
    workedHours:
      basis === "irregular" || anyIrregular
        ? round2(inYear.reduce((n, d) => n + d.minutes, 0) / 60)
        : null,
    rolledUp,
    nextYear:
      later.bookedHours || later.pendingHours
        ? {
            ...next,
            ...later,
            bookedDays: asDays(later.bookedHours),
            pendingDays: asDays(later.pendingHours),
          }
        : null,
  };
}
