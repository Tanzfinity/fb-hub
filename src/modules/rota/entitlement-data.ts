import "server-only";
import type { Supabase } from "@/core/server-action";
import {
  holidayBalance,
  type ContractPeriod,
  type EntitlementFacts,
  type HolidayBalance,
  type PayPeriod,
  type TakenRequest,
} from "./entitlement";

type RawRequest = Omit<TakenRequest, "hoursPerDay"> & { hoursPerDay: number | string | null };

type RawFacts = {
  membershipId: string;
  employmentType: string | null;
  basisOverride: "fixed" | "irregular" | null;
  workingDays: number[] | null;
  contractedHours: number | string | null;
  orgDayHours: number | string | null;
  defaultLeaveDays: number | string | null;
  leaveYearStartMonth: number | null;
  leaveHoursOverride: number | string | null;
  rolledUpChanges: { from: string; on: boolean }[] | null;
  payPeriod: PayPeriod | null;
  startsOn: string | null;
  endsOn: string | null;
  contracts:
    | (Omit<ContractPeriod, "contractedHours"> & { contractedHours: number | string | null })[]
    | null;
  bankHolidays: string[] | null;
  workedDays: { date: string; minutes: number }[] | null;
  requests: RawRequest[] | null;
  /** Leave in the next leave year; missing until the database sends it. */
  laterRequests?: RawRequest[] | null;
};

const num = (v: number | string | null | undefined) =>
  v === null || v === undefined ? null : Number(v);

const toRequests = (rows: RawRequest[] | null | undefined): TakenRequest[] =>
  (rows ?? []).map((r) => ({ ...r, hoursPerDay: num(r.hoursPerDay) }));

/** The database's facts (public.leave_entitlement_facts) as the calculation's input. */
export function toFacts(raw: RawFacts): EntitlementFacts {
  return {
    membershipId: raw.membershipId,
    employmentType: raw.employmentType,
    basisOverride: raw.basisOverride,
    workingDays: raw.workingDays,
    contractedHours: num(raw.contractedHours),
    orgDayHours: num(raw.orgDayHours),
    defaultLeaveDays: num(raw.defaultLeaveDays) ?? 28,
    leaveYearStartMonth: raw.leaveYearStartMonth ?? 1,
    leaveHoursOverride: num(raw.leaveHoursOverride),
    rolledUpChanges: raw.rolledUpChanges ?? [],
    payPeriod: raw.payPeriod ?? "monthly",
    startsOn: raw.startsOn ?? null,
    endsOn: raw.endsOn ?? null,
    contracts: (raw.contracts ?? []).map((c) => ({
      ...c,
      contractedHours: num(c.contractedHours),
    })),
    bankHolidays: raw.bankHolidays ?? [],
    workedDays: raw.workedDays ?? [],
    requests: toRequests(raw.requests),
    laterRequests: toRequests(raw.laterRequests),
  };
}

/** The facts themselves, for people who may see them (public.leave_entitlement_facts). */
export async function loadEntitlementFacts(
  supabase: Supabase,
  orgId: string,
  membershipIds: string[],
): Promise<Map<string, EntitlementFacts>> {
  const out = new Map<string, EntitlementFacts>();
  for (let i = 0; i < membershipIds.length; i += 500) {
    const { data, error } = await supabase.rpc("leave_entitlement_facts", {
      p_org: orgId,
      p_memberships: membershipIds.slice(i, i + 500),
    });
    if (error) throw new Error(`Holiday balances could not be loaded (${error.code ?? "error"}).`);
    for (const row of data ?? []) out.set(row.membership_id, toFacts(row.facts as RawFacts));
  }
  return out;
}

/**
 * Holiday balances for these people (only those the caller may see: themselves, or people
 * they manage in their departments). Missing people are simply not in the map. A failed
 * batch is thrown (review C, minor 11), so a page shows its error rather than no balances.
 */
export async function loadHolidayBalances(
  supabase: Supabase,
  orgId: string,
  membershipIds: string[],
  today: string,
): Promise<Map<string, HolidayBalance>> {
  const facts = await loadEntitlementFacts(supabase, orgId, membershipIds);
  return new Map([...facts].map(([id, f]) => [id, holidayBalance(f, today)]));
}
