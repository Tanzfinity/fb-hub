import { isoToLondonLocal, londonLocalToIso } from "@/core/time";

/**
 * Pure summaries for the staff home's cards (tested without a database).
 */

/** Statuses that are still open on a person's request (L adds clarification_requested). */
const OPEN_STATUSES = new Set(["pending", "clarification_requested"]);

export type RequestRow = { status: string | null; starts_on?: string; ends_on?: string };

/**
 * The person's own requests at a glance: how many are still open (waiting for a decision or for
 * their reply), and when their next approved time off starts (today when it has started).
 * Statuses are read as stored text, so new statuses never count as approved.
 */
export function requestSummary(
  leave: RequestRow[],
  availability: RequestRow[],
  today: string,
): { waiting: number; nextLeave: string | null } {
  const waiting = [...leave, ...availability].filter((r) =>
    OPEN_STATUSES.has(r.status ?? ""),
  ).length;
  const upcoming = leave
    .filter((r) => r.status === "approved" && r.starts_on && r.ends_on && r.ends_on >= today)
    .map((r) => (r.starts_on! < today ? today : r.starts_on!))
    .sort();
  return { waiting, nextLeave: upcoming[0] ?? null };
}

export type SopDoc = {
  id: string;
  title: string;
  current_version_id: string | null;
  archived_at: string | null;
};
export type SopVersion = {
  id: string;
  status: string;
  target_role_ids: string[] | null;
  target_location_ids: string[] | null;
};

/**
 * Published procedures aimed at this person: the live document's current version is published,
 * and it targets every role or theirs, and every property or one of theirs. (SOPs carry no
 * department tag; department module grants already decide whether the person has SOPs at all.)
 * The same rule as the procedures_for_me AI tool.
 */
export function proceduresForPerson(
  docs: SopDoc[],
  versions: SopVersion[],
  who: { roleId: string; locationIds: string[]; allLocations: boolean },
): SopDoc[] {
  const published = new Map(versions.filter((v) => v.status === "published").map((v) => [v.id, v]));
  return docs.filter((d) => {
    if (d.archived_at || !d.current_version_id) return false;
    const v = published.get(d.current_version_id);
    if (!v) return false;
    const roles = v.target_role_ids ?? [];
    const locs = v.target_location_ids ?? [];
    const roleOk = roles.length === 0 || roles.includes(who.roleId);
    const locOk =
      locs.length === 0 || who.allLocations || locs.some((l) => who.locationIds.includes(l));
    return roleOk && locOk;
  });
}

type ShiftTimes = { starts_at: string; ends_at: string };

/**
 * Today's shifts for the phone Today: still to finish and starting today (London), or started
 * earlier and still going. With none today, the next one. Pass the person's own announced shifts.
 */
export function todayShifts<T extends ShiftTimes>(
  shifts: T[],
  now: string,
  today: string,
): { today: T[]; next: T | null } {
  const live = [...shifts]
    .filter((s) => s.ends_at > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const todays = live.filter(
    (s) => s.starts_at <= now || isoToLondonLocal(s.starts_at).slice(0, 10) === today,
  );
  return { today: todays, next: todays.length ? null : (live[0] ?? null) };
}

export type ChecklistDue = {
  template_id: string;
  template_name: string;
  location_id: string;
  due_time: string | null;
  run_id: string | null;
  run_status: string | null;
  is_overdue: boolean;
};
export type TaskDue = { id: string; title: string; due_at: string | null };
export type ToDoItem = {
  key: string;
  kind: "checklist" | "task";
  title: string;
  /** When it is due (UTC), or null. */
  dueAt: string | null;
  overdue: boolean;
  started: boolean;
  checklist?: ChecklistDue;
  taskId?: string;
};

/**
 * "To do now": today's unfinished checklists at the property they are working at and their open
 * tasks, soonest due first, undated last (checklists before tasks).
 */
export function toDoNow(
  checklists: ChecklistDue[],
  tasks: TaskDue[],
  opts: { now: string; today: string; locationId: string | null },
): ToDoItem[] {
  const fromChecks: ToDoItem[] = checklists
    .filter((c) => c.run_status !== "completed")
    .filter((c) => !opts.locationId || c.location_id === opts.locationId)
    .map((c) => ({
      key: `checklist:${c.template_id}:${c.location_id}`,
      kind: "checklist",
      title: c.template_name,
      dueAt: c.due_time ? londonLocalToIso(`${opts.today}T${c.due_time.slice(0, 5)}`) : null,
      overdue: c.is_overdue,
      started: Boolean(c.run_id),
      checklist: c,
    }));
  const fromTasks: ToDoItem[] = tasks.map((k) => ({
    key: `task:${k.id}`,
    kind: "task",
    title: k.title,
    dueAt: k.due_at ? new Date(k.due_at).toISOString() : null,
    overdue: Boolean(k.due_at && new Date(k.due_at).toISOString() < opts.now),
    started: false,
    taskId: k.id,
  }));
  const rank = (i: ToDoItem) => (i.dueAt ? 0 : i.kind === "checklist" ? 1 : 2);
  return [...fromChecks, ...fromTasks].sort(
    (a, b) => rank(a) - rank(b) || (a.dueAt ?? "").localeCompare(b.dueAt ?? ""),
  );
}
