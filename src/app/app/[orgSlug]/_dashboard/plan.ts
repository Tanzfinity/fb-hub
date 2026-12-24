import { isoToLondonLocal } from "@/core/time";
import type { ChecklistToday, EventToday, Loaded, ShiftsToday } from "./data";

/**
 * Today's Plan: the timed items the Overview already loads, in time order (London). Pure: it
 * shapes what `data.ts` read for other cards, so it adds no query.
 * - Checks with a due time (`todays_checklists`), ticked when done. Checks with no due time
 *   are not timed, so they are left out.
 * - Events starting today, with the final numbers when given (else the booked guests).
 * - Shifts starting today, grouped by start time. Overnight shifts that began yesterday are
 *   not today's plan.
 * Briefings are not loaded on the Overview, so they are not listed (recorded in N3.2).
 * A failed read sets `failed`; nothing is invented for it.
 */
export type PlanItem =
  | {
      key: string;
      time: string;
      kind: "check";
      title: string;
      where: string | null;
      done: boolean;
      href: string;
    }
  | { key: string; time: string; kind: "event"; title: string; guests: number; href: string }
  | { key: string; time: string; kind: "shifts"; count: number; people: string[]; href: string };

const KIND_ORDER = { shifts: 0, check: 1, event: 2 } as const;

export function todaysPlan(input: {
  checks: Loaded<ChecklistToday[]>;
  events: Loaded<Omit<EventToday, "event_type" | "status">[]>;
  shifts: Loaded<Pick<ShiftsToday, "shifts">>;
  today: string;
  base: string;
  /** Name each check's property (more than one property in scope). */
  showWhere: boolean;
}): { items: PlanItem[]; failed: boolean } {
  const { checks, events, shifts, today, base, showWhere } = input;
  const items: PlanItem[] = [];

  for (const c of checks.data ?? []) {
    if (!c.due_time) continue;
    items.push({
      key: `check-${c.template_id}-${c.location_id}`,
      time: c.due_time.slice(0, 5),
      kind: "check",
      title: c.template_name,
      where: showWhere ? c.location_name : null,
      done: c.run_status === "completed",
      href: `${base}/checklists`,
    });
  }

  for (const e of events.data ?? []) {
    items.push({
      key: `event-${e.id}`,
      time: isoToLondonLocal(e.starts_at).slice(11, 16),
      kind: "event",
      title: e.title,
      guests: e.final_guests ?? e.guests,
      href: `${base}/events/${e.id}`,
    });
  }

  // Everyone who starts at each time, in rota order; open shifts count but have no name.
  const starts = new Map<string, { count: number; people: string[] }>();
  for (const s of shifts.data?.shifts ?? []) {
    const local = isoToLondonLocal(s.starts_at);
    if (local.slice(0, 10) !== today) continue;
    const time = local.slice(11, 16);
    const at = starts.get(time) ?? { count: 0, people: [] };
    at.count += 1;
    if (s.membership_id) at.people.push(s.membership_id);
    starts.set(time, at);
  }
  for (const [time, { count, people }] of starts)
    items.push({
      key: `shifts-${time}`,
      time,
      kind: "shifts",
      count,
      people,
      href: `${base}/rota?view=day`,
    });

  items.sort(
    (a, b) =>
      a.time.localeCompare(b.time) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.key.localeCompare(b.key),
  );
  const failed = [checks, events, shifts].some((r) => r.error === "failed");
  return { items, failed };
}
