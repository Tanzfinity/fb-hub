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
