import { holidayBalance, type EntitlementFacts } from "@/modules/rota/entitlement";
import type { ShiftLite } from "./logic";

export type Allowance =
  { state: "left"; hours: number; days: number | null } | { state: "next_year" };

/** PostgREST's answer when the app is newer than the database. */
export const NO_SUCH_FUNCTION = "PGRST202";

/** What a manager sees before approving leave: clashing shifts and the holiday left afterwards. */
export type LeaveCheck = {
  /** Published shifts, not started, on the days (and times) asked for. Null: could not be read. */
  shifts: Pick<ShiftLite, "id" | "startsAt" | "endsAt">[] | null;
  /** How many more they have where the caller cannot see: a number and nothing else. */
  elsewhere: number;
  /** Null for leave that uses no allowance, or a person with no balance. */
  allowance: Allowance | null;
  allowanceFailed: boolean;
};

/**
 * The balance as it will be once this request is approved: the same calculation, with the request
 * counted as booked. The facts cover the leave year of today, so leave starting after it has no answer.
 */
export function allowanceAfter(
  facts: EntitlementFacts,
  r: { startsOn: string; endsOn: string; startTime: string | null },
  today: string,
): Allowance | null {
  const at = facts.requests.findIndex(
    (x) =>
      x.status !== "approved" &&
      x.startsOn === r.startsOn &&
      x.endsOn === r.endsOn &&
      x.startTime === (r.startTime?.slice(0, 5) ?? null),
  );
  const b = holidayBalance(
    {
      ...facts,
      requests: facts.requests.map((x, i) => (i === at ? { ...x, status: "approved" } : x)),
    },
    today,
  );
  if (!b.hasBalance) return null;
  if (r.startsOn > b.to) return { state: "next_year" };
  return at < 0 ? null : { state: "left", hours: b.leftHours, days: b.leftDays };
}
