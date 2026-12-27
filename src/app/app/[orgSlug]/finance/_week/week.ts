import { addDays } from "@/core/time";

/** The week of an operations manager, worked out from what each part of the app has. Pure. */

export type WeekDay = {
  day: string;
  rooms: number | null;
  covers: number | null;
  sales: number | null;
  /** What the rota costs, drafts included. */
  cost: number | null;
  /** Beside an equal share of the weekly budget. */
  off: number | null;
  uncosted: number;
  events: string[];
};
type Totals = Pick<WeekDay, "rooms" | "covers" | "sales" | "cost" | "off">;
export type Week = {
  days: WeekDay[];
  total: Totals;
  uncosted: number;
  shareBp: number | null;
  budgetShareBp: number | null;
  /** The days over their budget, the most first. */
  over: WeekDay[];
};

/** Shifts without a pay rate are not in the cost: what is over stays over, what is under is not known. */
const beside = (cost: number | null, budget: number | null, uncosted: number) => {
  if (cost === null || budget === null) return null;
  const off = Math.round(cost - budget);
  return uncosted > 0 && off <= 0 ? null : off || 0;
};
const bp = (part: number | null, of: number | null) =>
  part === null || !of ? null : Math.round((part / of) * 10_000);

/** null for a list: this person can't see it, or the business does not use it. */
export function weekOf(x: {
  monday: string;
  rooms: { day: string; rooms: number | null }[] | null;
  covers: { day: string; covers: number | null; pence: number | null }[] | null;
  cost: { day: string; pence: number; uncosted: number }[] | null;
  budgetPence: number | null;
  events: { day: string; title: string }[];
}): Week {
  const days = Array.from({ length: 7 }, (_, i): WeekDay => {
    const day = addDays(x.monday, i);
    const forecast = x.covers?.find((c) => c.day === day);
    const cost = x.cost?.find((c) => c.day === day);
    const uncosted = cost?.uncosted ?? 0;
    // A day without a shift costs nothing. Shifts of which none has a pay rate don't cost £0.
    const pence = !x.cost || (uncosted > 0 && !cost!.pence) ? null : (cost?.pence ?? 0);
    return {
      day,
      rooms: x.rooms?.find((r) => r.day === day)?.rooms ?? null,
      covers: forecast?.covers ?? null,
      sales: forecast?.pence ?? null,
      cost: pence,
      off: beside(pence, x.budgetPence === null ? null : x.budgetPence / 7, uncosted),
      uncosted,
      events: x.events.filter((e) => e.day === day).map((e) => e.title),
    };
  });
  const sum = (key: "rooms" | "covers" | "sales") =>
    days.some((d) => d[key] === null) ? null : days.reduce((n, d) => n + d[key]!, 0);
  const uncosted = days.reduce((n, d) => n + d.uncosted, 0);
  // What is known of the cost, as the note about shifts without a pay rate says.
  const costed = days.filter((d) => d.cost !== null);
  const cost = costed.length ? costed.reduce((n, d) => n + d.cost!, 0) : null;
  const sales = sum("sales");
  return {
    days,
    total: {
      rooms: sum("rooms"),
      covers: sum("covers"),
      sales,
      cost,
      off: beside(cost, x.budgetPence, uncosted),
    },
    uncosted,
    shareBp: uncosted ? null : bp(cost, sales),
    budgetShareBp: bp(x.budgetPence, sales),
    over: days.filter((d) => (d.off ?? 0) >= 50).sort((a, b) => b.off! - a.off!),
  };
}

type Sold = {
  missing: { day: string; sales: string[] }[];
  closed: string[];
  /** pence null: two systems send the same sales, so nobody knows the amount. */
  streams: { line: string; pence?: number | null; days: { day: string; pence: number }[] }[];
};
/** What was sold on a day and on the same weekday before. Sales that did not arrive are not £0. */
export function salesOn(place: Sold, day: string) {
  const total = (d: string) => {
    if (place.missing.some((m) => m.day === d) || place.streams.some((s) => s.pence === null))
      return null;
    const found = place.streams.flatMap((s) => s.days.filter((x) => x.day === d));
    if (!found.length) return place.closed.includes(d) ? 0 : null;
    return found.reduce((n, x) => n + x.pence, 0);
  };
  return {
    /** False: sales are typed by the month or come from the accounts, so no day has a figure. */
    byDay: place.streams.length > 0 || place.missing.length > 0,
    total: total(day),
    before: total(addDays(day, -7)),
    streams: place.streams.flatMap((s) => {
      const at = s.days.find((x) => x.day === day);
      return at ? [{ line: s.line, pence: at.pence }] : [];
    }),
  };
}

type Shift = {
  id: string;
  department_id: string | null;
  membership_id: string | null;
  starts_at: string;
  ends_at: string;
  break_minutes: number;
};
/** Minutes worked in each department beside those of the published rota, the largest difference first. */
export function hoursByDepartment(x: {
  day: string;
  shifts: Shift[];
  worked: { department_id: string | null; minutes: number }[];
  names: ReadonlyMap<string, string>;
}) {
  const minutes = (s: Shift) =>
    Math.max(
      0,
      Math.round((Date.parse(s.ends_at) - Date.parse(s.starts_at)) / 60_000) - s.break_minutes,
    );
  const ids = new Set([...x.shifts, ...x.worked].map((r) => r.department_id));
  const rows = [...ids]
    .map((id) => {
      const planned = x.shifts
        .filter((s) => s.department_id === id)
        .reduce((n, s) => n + minutes(s), 0);
      const worked = x.worked
        .filter((w) => w.department_id === id)
        .reduce((n, w) => n + w.minutes, 0);
      return {
        id,
        name: id === null ? null : (x.names.get(id) ?? null),
        worked,
        planned,
        off: worked - planned,
      };
    })
    .filter((r) => r.worked || r.planned)
    .sort(
      (a, b) => Math.abs(b.off) - Math.abs(a.off) || (a.name ?? "").localeCompare(b.name ?? ""),
    );
  const total = rows.reduce(
    (n, r) => ({ worked: n.worked + r.worked, planned: n.planned + r.planned, off: n.off + r.off }),
    { worked: 0, planned: 0, off: 0 },
  );
  return { rows, total };
}
