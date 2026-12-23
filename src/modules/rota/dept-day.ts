import "server-only";
import { cache } from "react";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";
import { can, type Workspace } from "@/core/tenancy";
import { addDays, londonLocalToIso } from "@/core/time";
import { asAnnounced } from "./announced";

/**
 * Today's rota for one department (the first panel of the department home). Two reads side by
 * side: the day's shifts with the people's names in the same query, and the staffing levels.
 * Everything runs under the person's own RLS. If either read fails the whole day is `failed`:
 * the panel never shows a half-read rota as if it were complete. Pay is never read here.
 */
export type Loaded<T> = { data: T; error: null } | { data: null; error: "hidden" | "failed" };

export type DeptShift = {
  id: string;
  locationId: string;
  /** Null for an open shift. */
  membershipId: string | null;
  /** Null for an open shift, and when the person's name cannot be shown. */
  name: string | null;
  startsAt: string;
  endsAt: string;
  breakMinutes: number;
  /** London wall-clock "HH:MM", null when no time is planned. */
  breakStart: string | null;
  roleLabel: string | null;
  training: boolean;
  /** Not published yet: staff cannot see it. */
  draft: boolean;
  /** Published, then changed: staff still see the earlier version. */
  changed: boolean;
};

export type StaffingLevel = {
  id: string;
  locationId: string;
  startTime: string;
  endTime: string;
  headcount: number;
  roleLabel: string | null;
};

export type DeptRotaDay = {
  day: string;
  /** Every shift touching the day, including last night's (the panel leaves out finished ones). */
  shifts: DeptShift[];
  /** Null when the person may not see staffing levels: say nothing about them, not "none set". */
  levels: StaffingLevel[] | null;
  /** Shifts today at the property with no department, which are not in `shifts`. */
  noDepartment: number;
};

type ShiftRow = {
  id: string;
  location_id: string;
  department_id: string | null;
  membership_id: string | null;
  starts_at: string;
  ends_at: string;
  break_minutes: number;
  break_start: string | null;
  role_label: string | null;
  status: string;
  is_training: boolean;
  changed_since_publish: boolean;
  published_version: Json | null;
  member: { profile: ProfileName | null } | null;
};
type ProfileName = {
  full_name: string | null;
  preferred_name: string | null;
};

const SHIFT_COLUMNS =
  "id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes, break_start, role_label, status, is_training, changed_since_publish, published_version, member:memberships!shifts_membership_id_organisation_id_fkey(profile:profiles!memberships_user_id_fkey(full_name, preferred_name))";

function failed(what: string, error: { code?: string; message?: string } | null) {
  console.error(`department rota ${what} failed`, error?.code ?? "", error?.message ?? "");
  return { data: null, error: "failed" } as const;
}

/** 1 = Monday, for a YYYY-MM-DD date. */
const weekdayOf = (day: string) => ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

/** Start (inclusive) and end (exclusive) of a London day, as ISO timestamps. */
export function londonDay(day: string): { start: string; end: string } {
  return {
    start: londonLocalToIso(`${day}T00:00`)!,
    end: londonLocalToIso(`${addDays(day, 1)}T00:00`)!,
  };
}

/**
 * `locationId` null means a business-wide department: its shifts at every property the person can
 * see. Cached per request on the workspace and the three strings.
 */
export const loadDeptRotaDay = cache(
  async (
    ws: Workspace,
    deptId: string,
    locationId: string | null,
    day: string,
  ): Promise<Loaded<DeptRotaDay>> => {
    const manager = can(ws, "rota.manage");
    if (!ws.enabledModules.has("rota") || !(manager || can(ws, "rota.view")))
      return { data: null, error: "hidden" };
    const org = ws.organisation.id;
    const { start, end } = londonDay(day);
    // Shifts last at most 16 hours (a database rule), so nothing older can still be running.
    const since = new Date(Date.parse(start) - 16 * 3600_000).toISOString();
    const supabase = await createClient();
    const t = await getTranslations("common");

    let shiftsQuery = supabase
      .from("shifts")
      .select(SHIFT_COLUMNS)
      .eq("organisation_id", org)
      .gte("starts_at", since)
      .lt("starts_at", end)
      .gt("ends_at", start);
    // Shifts with no department come in the same read, only to be counted.
    shiftsQuery = locationId
      ? shiftsQuery
          .eq("location_id", locationId)
          .or(`department_id.eq.${deptId},department_id.is.null`)
      : shiftsQuery.eq("department_id", deptId);

    const readLevels = () => {
      const q = supabase
        .from("staffing_requirements")
        .select("id, location_id, start_time, end_time, headcount, role_label")
        .eq("organisation_id", org)
        .eq("department_id", deptId)
        .eq("weekday", weekdayOf(day));
      return (locationId ? q.eq("location_id", locationId) : q).order("start_time").order("id");
    };

    const [shiftsRes, levelsRes] = await Promise.all([
      shiftsQuery.order("starts_at").order("id"),
      // Only rota managers may read staffing levels.
      manager ? readLevels() : Promise.resolve({ data: null, error: null }),
    ]);
    if (shiftsRes.error || !shiftsRes.data) return failed("shifts", shiftsRes.error);
    if (manager && (levelsRes.error || !levelsRes.data))
      return failed("staffing levels", levelsRes.error);

    const rows = (shiftsRes.data as unknown as ShiftRow[])
      // Everyone but rota managers sees a changed shift as it was last announced.
      .map((s) => ({ seen: manager ? s : asAnnounced(s), row: s }))
      .filter(
        ({ seen }) =>
          Date.parse(seen.starts_at) < Date.parse(end) &&
          Date.parse(seen.ends_at) > Date.parse(start),
      );
    const shifts = rows
      .filter(({ seen }) => seen.department_id === deptId)
      .map(({ seen, row }): DeptShift => {
        const p = seen.membership_id === row.membership_id ? row.member?.profile : null;
        return {
          id: seen.id,
          locationId: seen.location_id,
          membershipId: seen.membership_id,
          name: seen.membership_id
            ? p
              ? p.preferred_name || p.full_name || t("unnamedColleague")
              : null
            : null,
          startsAt: seen.starts_at,
          endsAt: seen.ends_at,
          breakMinutes: seen.break_minutes,
          breakStart: seen.break_start?.slice(0, 5) ?? null,
          roleLabel: seen.role_label,
          training: seen.is_training,
          draft: seen.status === "draft",
          changed: manager && seen.changed_since_publish,
        };
      });
    return {
      data: {
        day,
        shifts,
        levels: manager
          ? (levelsRes.data ?? []).map((l) => ({
              id: l.id,
              locationId: l.location_id,
              startTime: l.start_time.slice(0, 5),
              endTime: l.end_time.slice(0, 5),
              headcount: l.headcount,
              roleLabel: l.role_label,
            }))
          : null,
        noDepartment: rows.filter(
          ({ seen }) =>
            seen.department_id === null && Date.parse(seen.starts_at) >= Date.parse(start),
        ).length,
      },
      error: null,
    };
  },
);

// Pure helpers ---------------------------------------------------------------------------------

export type ShiftState = "now" | "next" | "later" | "finished";
export type DeptRotaRow = DeptShift & { state: ShiftState; startedYesterday: boolean };

const ORDER: Record<ShiftState, number> = { now: 0, next: 1, later: 2, finished: 3 };

/**
 * The day's shifts with where each one stands at `now` (planned times, not clocking): on now
 * first, then who starts next, later starts, and finished ones last. Shifts from last night that
 * have ended are left out.
 */
export function rotaRows(data: DeptRotaDay, now: number): DeptRotaRow[] {
  const dayStart = Date.parse(londonDay(data.day).start);
  const upcoming = data.shifts.map((s) => Date.parse(s.startsAt)).filter((ms) => ms > now);
  const nextStart = upcoming.length ? Math.min(...upcoming) : null;
  return data.shifts
    .map((s): DeptRotaRow => {
      const start = Date.parse(s.startsAt);
      const state: ShiftState =
        Date.parse(s.endsAt) <= now
          ? "finished"
          : start <= now
            ? "now"
            : start === nextStart
              ? "next"
              : "later";
      return { ...s, state, startedYesterday: start < dayStart };
    })
    .filter((r) => !(r.startedYesterday && r.state === "finished"))
    .sort(
      (a, b) =>
        ORDER[a.state] - ORDER[b.state] ||
        Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
        (a.name ?? "\uffff").localeCompare(b.name ?? "\uffff", "en-GB") ||
        a.id.localeCompare(b.id),
    );
}

export type BreakPlan =
  | { kind: "none" }
  | { kind: "untimed"; minutes: number }
  | { kind: "timed"; at: string; minutes: number };

/** A start time without a length is not a planned break: the rota counts breaks in minutes. */
export function breakPlan(s: Pick<DeptShift, "breakMinutes" | "breakStart">): BreakPlan {
  if (s.breakMinutes <= 0) return { kind: "none" };
  return s.breakStart
    ? { kind: "timed", at: s.breakStart, minutes: s.breakMinutes }
    : { kind: "untimed", minutes: s.breakMinutes };
}

export type CoverGap = {
  levelId: string;
  locationId: string;
  roleLabel: string | null;
  from: string;
  to: string;
  /** People still needed: the level less the people scheduled at that moment. */
  short: number;
  /** Open shifts running throughout, which would help if filled. */
  open: number;
};

const sameRole = (a: string | null, b: string | null) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/**
 * When the department is below a staffing level, from `after` on. The level is checked moment by
 * moment, so two people who hand over halfway count as cover for the whole period (`coverage()`
 * in planning.ts counts only people present throughout). One person counts once even with two
 * overlapping shifts; training shifts do not count (as on the rota); planned breaks do not reduce
 * cover (as on the rota); unpublished shifts do count and are marked as such in the list.
 */
export function coverGaps(data: DeptRotaDay, after = 0): CoverGap[] {
  const out: CoverGap[] = [];
  for (const level of data.levels ?? []) {
    const from = Math.max(after, Date.parse(londonLocalToIso(`${data.day}T${level.startTime}`)!));
    const to = Date.parse(londonLocalToIso(`${data.day}T${level.endTime}`)!);
    if (from >= to) continue;
    const shifts = data.shifts
      .filter(
        (s) =>
          !s.training &&
          s.locationId === level.locationId &&
          (!level.roleLabel || sameRole(s.roleLabel, level.roleLabel)),
      )
      .map((s) => ({ s, a: Date.parse(s.startsAt), b: Date.parse(s.endsAt) }));
    const edges = [...new Set([from, to, ...shifts.flatMap(({ a, b }) => [a, b])])]
      .filter((ms) => ms >= from && ms <= to)
      .sort((x, y) => x - y);
    let last: CoverGap | null = null;
    for (let i = 0; i + 1 < edges.length; i++) {
      const present = shifts.filter(({ a, b }) => a <= edges[i] && b >= edges[i + 1]);
      const people = new Set(present.flatMap(({ s }) => s.membershipId ?? []));
      const short = level.headcount - people.size;
      if (short <= 0) {
        last = null;
        continue;
      }
      const open = present.filter(({ s }) => !s.membershipId).length;
      const end = new Date(edges[i + 1]).toISOString();
      if (last && last.short === short && last.open === open) last.to = end;
      else {
        last = {
          levelId: level.id,
          locationId: level.locationId,
          roleLabel: level.roleLabel,
          from: new Date(edges[i]).toISOString(),
          to: end,
          short,
          open,
        };
        out.push(last);
      }
    }
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.levelId.localeCompare(b.levelId));
}

/** The timeline's hours: whole hours around the shifts shown, at least eight of them. */
export function timelineSpan(rows: Pick<DeptShift, "startsAt" | "endsAt">[], day: string) {
  const H = 3600_000;
  const dayStart = Date.parse(londonDay(day).start);
  const starts = rows.map((r) => Math.max(dayStart, Date.parse(r.startsAt)));
  const from = Math.floor(Math.min(...starts) / H) * H;
  const to = Math.ceil(Math.max(...rows.map((r) => Date.parse(r.endsAt))) / H) * H;
  return { from, to: Math.max(to, from + 8 * H) };
}
