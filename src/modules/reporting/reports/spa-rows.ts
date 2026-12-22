import { formatPence } from "@/core/money";

/**
 * Spa report figures: counts and booked minutes only. The select list is the whole of what the
 * report reads, so no guest name, stay reference or consultation field can reach a report.
 */
export const SPA_REPORT_SELECT =
  "id, location_id, therapist_id, room_id, status, starts_at, ends_at";

export type SpaReportAppt = {
  id: string;
  location_id: string;
  therapist_id: string | null;
  room_id: string | null;
  status: string;
  starts_at: string;
  ends_at: string;
};

export type SpaCounts = {
  booked: number;
  completed: number;
  cancelled: number;
  noShow: number;
  /** Minutes booked, cancellations left out (a no-show still held the slot). */
  minutes: number;
};

export type SpaTally = SpaCounts & { key: string | null };

const empty = (): SpaCounts => ({ booked: 0, completed: 0, cancelled: 0, noShow: 0, minutes: 0 });

function add(c: SpaCounts, a: SpaReportAppt) {
  c.booked++;
  if (a.status === "completed") c.completed++;
  if (a.status === "cancelled") c.cancelled++;
  if (a.status === "no_show") c.noShow++;
  if (a.status !== "cancelled")
    c.minutes += Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000);
}

export function spaTotals(rows: SpaReportAppt[]): SpaCounts {
  const c = empty();
  for (const a of rows) add(c, a);
  return c;
}

/** One tally per therapist or room (null = not assigned yet), busiest first, unassigned last. */
export function spaTallies(rows: SpaReportAppt[], by: "therapist_id" | "room_id"): SpaTally[] {
  const m = new Map<string | null, SpaCounts>();
  for (const a of rows) {
    const k = a[by];
    if (!m.has(k)) m.set(k, empty());
    add(m.get(k)!, a);
  }
  return [...m.entries()]
    .map(([key, c]) => ({ key, ...c }))
    .sort((x, y) =>
      x.key === null ? 1 : y.key === null ? -1 : y.booked - x.booked || y.minutes - x.minutes,
    );
}

/** What `spa_booking_summary` returns: figures only, never a guest field. */
export type SpaSummary = {
  revenue_gross_pence: number;
  revenue_net_pence: number;
  booked_minutes: number;
  room_utilisation_pct: number | null;
  therapist_utilisation_pct: number | null;
  therapist_basis: "shifts" | "opening_hours";
  revenue_per_treatment_hour_pence: number | null;
  no_show_rate_pct: number | null;
  cancellation_rate_pct: number | null;
  waitlist_not_booked: number;
  to_post_count: number;
};

export type SpaSummaryFigure = {
  key:
    | "revenueGross"
    | "revenueNet"
    | "revenuePerHour"
    | "roomUse"
    | "therapistUse"
    | "noShowRate"
    | "cancelRate"
    | "waitlist"
    | "toPost";
  value: string;
  problem?: boolean;
  /** For therapist use: what the minutes were divided by. */
  basis?: SpaSummary["therapist_basis"];
};

const pct = (n: number | null) => (n === null ? "—" : `${Number(n)}%`);
const money = (n: number | null) => (n === null ? "—" : formatPence(n));

/** The summary as report figures. No-shows and room charges still to post are problems. */
export function spaSummaryFigures(s: SpaSummary): SpaSummaryFigure[] {
  return [
    { key: "revenueGross", value: money(s.revenue_gross_pence) },
    { key: "revenueNet", value: money(s.revenue_net_pence) },
    { key: "revenuePerHour", value: money(s.revenue_per_treatment_hour_pence) },
    { key: "roomUse", value: pct(s.room_utilisation_pct) },
    { key: "therapistUse", value: pct(s.therapist_utilisation_pct), basis: s.therapist_basis },
    {
      key: "noShowRate",
      value: pct(s.no_show_rate_pct),
      problem: (s.no_show_rate_pct ?? 0) > 0,
    },
    { key: "cancelRate", value: pct(s.cancellation_rate_pct) },
    { key: "waitlist", value: String(s.waitlist_not_booked) },
    { key: "toPost", value: String(s.to_post_count), problem: s.to_post_count > 0 },
  ];
}
