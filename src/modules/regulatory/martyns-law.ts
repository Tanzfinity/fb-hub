/**
 * Martyn's Law readiness (standard tier): pure rules for the page.
 * Thresholds from the GOV.UK factsheets (updated 24/07/2026): 200–799 people expected, staff
 * included, is the standard tier; 800 or more is the enhanced tier, which this pack does not cover.
 * A guide only: nothing here says a venue complies.
 */

/** In the order the pack stores them (mlaw_sites.sop_ids and drill_template_ids). */
export const PROCEDURES = ["evacuation", "invacuation", "lockdown", "communication"] as const;
export type Procedure = (typeof PROCEDURES)[number];

export const DRILL_MONTHS = [3, 6, 12] as const;
export type DrillMonths = (typeof DRILL_MONTHS)[number];

export type Tier = "unknown" | "below" | "standard" | "enhanced";

export function tierFor(capacity: number | null): Tier {
  if (capacity === null) return "unknown";
  if (capacity < 200) return "below";
  if (capacity < 800) return "standard";
  return "enhanced";
}

/** Adds whole months to an ISO date, keeping the day within the target month. */
function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * When the next drill is due: the last completed drill (or the day the pack was made, if there has
 * been none) plus the interval. All dates are ISO YYYY-MM-DD in the business's time zone.
 */
export function drillDue(
  lastDrill: string | null,
  packCreated: string | null,
  months: DrillMonths,
  today: string,
): { dueOn: string | null; overdue: boolean } {
  if (packCreated === null && lastDrill === null) return { dueOn: null, overdue: false };
  const dueOn = addMonths((lastDrill ?? packCreated) as string, months);
  return { dueOn, overdue: dueOn <= today };
}

export function awareness(
  aware: number,
  staff: number,
): { aware: number; staff: number; all: boolean } {
  return { aware, staff, all: staff > 0 && aware >= staff };
}
