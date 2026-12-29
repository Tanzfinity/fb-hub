import { addDays } from "@/core/time";

/** The reasons for leaving (the database holds the same list). No free text: no health details. */
export const LEAVING_REASONS = [
  "new_job",
  "pay_hours",
  "moving_study",
  "contract_end",
  "retirement",
  "redundancy",
  "dismissal",
  "other",
  "not_recorded",
] as const;
export type LeavingReason = (typeof LEAVING_REASONS)[number];

/** One row of member_dates_list(): someone whose dates the reader may set. */
export type MemberDates = {
  membership_id: string;
  full_name: string;
  status: string;
  starts_on: string | null;
  ends_on: string | null;
  reason: string | null;
};

/** How long someone stays in the list of joiners. */
export const JOINED_DAYS = 90;

/** Joined lately or starting soon, leaving, and left. Everybody else is in none of the lists. */
export function groupByDates(people: readonly MemberDates[], today: string) {
  const left = people.filter((p) => p.ends_on && (p.status === "suspended" || p.ends_on < today));
  const gone = new Set(left);
  const leaving = people.filter((p) => p.ends_on && !gone.has(p));
  const since = addDays(today, -JOINED_DAYS);
  return {
    joined: people
      .filter((p) => !p.ends_on && p.starts_on && p.starts_on >= since)
      .sort((a, b) => b.starts_on!.localeCompare(a.starts_on!)),
    leaving: leaving.sort((a, b) => a.ends_on!.localeCompare(b.ends_on!)),
    left: left.sort((a, b) => b.ends_on!.localeCompare(a.ends_on!)),
  };
}
