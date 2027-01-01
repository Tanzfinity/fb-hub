import "server-only";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { listFormerPeople, listTeam } from "@/core/people";
import type { Workspace } from "@/core/tenancy";
import { addDays, londonToday, nowMs } from "@/core/time";
import { visitorsAway } from "@/modules/rota/visitors-away";
import { weekBounds } from "@/modules/rota/week";
import {
  entryFlags,
  noShows,
  paidMinutes,
  scheduledMinutes,
  breakMinutes,
  type Break,
  type Entry,
  type Flag,
  type Shift,
} from "./attendance";
import { fetchAll } from "@/lib/supabase/fetch-all";

export type TimesheetRow = {
  entry: Entry & {
    method: string;
    managerNote: string | null;
    originalClockInAt: string | null;
    originalClockOutAt: string | null;
    outDistanceM: number | null;
    autoApproved: boolean;
  };
  /** Paid minutes minus the shift's paid minutes (finished entries on the rota only). */
  variance: number | null;
  shift?: Shift;
  breakMinutes: number;
  paidMinutes: number;
  flags: Flag[];
  /** Each time its approval was taken back, oldest first, with what had been approved. */
  reopened: {
    at: string;
    reason: string;
    clockInAt: string;
    clockOutAt: string;
    breakMinutes: number;
    exportedAt: string | null;
  }[];
};

/** One week of clocked time at a property, compared with the published rota. */
export function loadTimesheetWeek(ws: Workspace, locationId: string, monday: string) {
  return loadTimesheetRange(ws, locationId, monday, addDays(monday, 6));
}

/** Clocked time at a property from `from` to `to` (London dates, inclusive), against the rota. */
export async function loadTimesheetRange(
  ws: Workspace,
  locationId: string,
  fromDay: string,
  toDay: string,
) {
  const supabase = await createClient();
  const org = ws.organisation.id;
  const startIso = weekBounds(fromDay).startIso;
  const endIso = weekBounds(addDays(toDay, 1)).startIso;
  const nowIso = new Date(nowMs()).toISOString();
  const [team, entriesRes, shiftsRes, leaveRes, away, reopenedRes] = await Promise.all([
    listTeam(ws),
    fetchAll((from, to) =>
      supabase
        .from("time_entries")
        .select(
          "id, membership_id, shift_id, clock_in_at, clock_out_at, break_minutes_override, in_outside, out_outside, in_distance_m, out_distance_m, status, method, manager_note, original_clock_in_at, original_clock_out_at, auto_approved, no_clock_out",
        )
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .gte("clock_in_at", startIso)
        .lt("clock_in_at", endIso)
        .order("clock_in_at")
        .order("id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from("shifts")
        .select("id, membership_id, starts_at, ends_at, break_minutes")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .eq("status", "published")
        .gte("starts_at", startIso)
        .lt("starts_at", endIso)
        .order("starts_at")
        .order("id")
        .range(from, to),
    ),
    // Approved leave and recorded absences this week (RLS: only what the manager may see),
    // so a no-show already recorded is not flagged again.
    fetchAll((from, to) =>
      supabase
        .from("leave_requests")
        .select("id, membership_id, starts_on, ends_on")
        .eq("organisation_id", org)
        .eq("status", "approved")
        .lte("starts_on", addDays(toDay, 1))
        .gte("ends_on", addDays(fromDay, -1))
        .order("starts_on")
        .order("id")
        .range(from, to),
    ),
    visitorsAway(ws, supabase, addDays(fromDay, -1), addDays(toDay, 1)),
    // Approvals taken back (RLS: whoever may see the entry), by the time as it was approved.
    fetchAll((from, to) =>
      supabase
        .from("time_entry_reopenings")
        .select(
          "id, entry_id, reason, reopened_at, clock_in_at, clock_out_at, break_minutes, exported_at",
        )
        .eq("organisation_id", org)
        .gte("clock_in_at", weekBounds(addDays(fromDay, -1)).startIso)
        .lt("clock_in_at", weekBounds(addDays(toDay, 2)).startIso)
        .order("reopened_at")
        .order("id")
        .range(from, to),
    ),
  ]);
  const ids = (entriesRes.data ?? []).map((e) => e.id);
  // In batches (a long id list overflows the request URL), each read in full
  // (a busy week can have more than 1,000 breaks).
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += 150) batches.push(ids.slice(i, i + 150));
  const breakPages = await Promise.all(
    batches.map((batch) =>
      fetchAll((a, b) =>
        supabase
          .from("time_breaks")
          .select("id, entry_id, started_at, ended_at")
          .in("entry_id", batch)
          .order("id")
          .range(a, b),
      ),
    ),
  );
  // Reads that failed: without them hours, missed shifts and approvals cannot be trusted.
  const failed = {
    time: Boolean(entriesRes.error) || breakPages.some((p) => p.error),
    shifts: Boolean(shiftsRes.error),
    leave: Boolean(leaveRes.error || away.error),
    reopened: Boolean(reopenedRes.error),
  };
  const breaksData = breakPages.flatMap((p) => p.data ?? []);
  const breaks: Break[] = (breaksData ?? []).map((b) => ({
    entryId: b.entry_id,
    startedAt: b.started_at,
    endedAt: b.ended_at,
  }));
  const shifts: Shift[] = (shiftsRes.data ?? []).map((s) => ({
    id: s.id,
    membershipId: s.membership_id,
    startsAt: s.starts_at,
    endsAt: s.ends_at,
    breakMinutes: s.break_minutes,
  }));
  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const rows: TimesheetRow[] = (entriesRes.data ?? []).map((e) => {
    const entry = {
      id: e.id,
      membershipId: e.membership_id,
      shiftId: e.shift_id,
      clockInAt: e.clock_in_at,
      clockOutAt: e.clock_out_at,
      breakMinutesOverride: e.break_minutes_override,
      inOutside: e.in_outside,
      outOutside: e.out_outside,
      inDistanceM: e.in_distance_m,
      outDistanceM: e.out_distance_m,
      status: e.status,
      method: e.method,
      managerNote: e.manager_note,
      originalClockInAt: e.original_clock_in_at,
      originalClockOutAt: e.original_clock_out_at,
      autoApproved: e.auto_approved,
      noClockOut: e.no_clock_out,
    };
    const shift = e.shift_id ? shiftById.get(e.shift_id) : undefined;
    const paid = paidMinutes(entry, breaks, nowIso);
    return {
      entry,
      shift,
      variance: shift && entry.clockOutAt ? paid - scheduledMinutes(shift) : null,
      breakMinutes: breakMinutes(entry, breaks, nowIso),
      paidMinutes: paidMinutes(entry, breaks, nowIso),
      // Without the rota nobody can be called off the rota.
      flags: entryFlags(entry, breaks, shift, nowIso).filter(
        (f) => !(failed.shifts && f.kind === "unplanned"),
      ),
      reopened: (reopenedRes.data ?? [])
        .filter((r) => r.entry_id === e.id)
        .map((r) => ({
          at: r.reopened_at,
          reason: r.reason,
          clockInAt: r.clock_in_at,
          clockOutAt: r.clock_out_at,
          breakMinutes: r.break_minutes,
          exportedAt: r.exported_at,
        })),
    };
  });
  const names = new Map(team.map((m) => [m.membershipId, m.name]));
  // An earlier period: whoever has left since is named too (read only when somebody is missing).
  const seen = [...rows.map((r) => r.entry), ...shifts].map((x) => x.membershipId);
  if (seen.some((id) => id && !names.has(id))) {
    for (const p of await listFormerPeople(ws)) names.set(p.membershipId, p.name);
    const erased = (await getTranslations("common"))("formerColleague");
    for (const id of seen) if (id && !names.has(id)) names.set(id, erased);
  }
  const people = [
    ...new Set([
      ...rows.map((r) => r.entry.membershipId),
      ...shifts.map((s) => s.membershipId ?? ""),
    ]),
  ]
    .filter(Boolean)
    .map((id) => ({
      membershipId: id,
      name: names.get(id) ?? "",
      scheduled: shifts
        .filter((s) => s.membershipId === id)
        .reduce((sum, s) => sum + scheduledMinutes(s), 0),
      paid: rows
        .filter((r) => r.entry.membershipId === id)
        .reduce((sum, r) => sum + r.paidMinutes, 0),
      rows: rows.filter((r) => r.entry.membershipId === id),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  return {
    failed: { ...failed, any: Object.values(failed).some(Boolean) },
    people,
    rows,
    // Never call someone a no-show when their clock-ins or leave could not be read.
    noShows:
      failed.time || failed.leave
        ? []
        : noShows(
            shifts,
            rows.map((r) => r.entry),
            nowIso,
            [...(leaveRes.data ?? []), ...away.days].map((l) => ({
              membershipId: l.membership_id,
              startsOn: l.starts_on,
              endsOn: l.ends_on,
            })),
          ),
    names,
    team: team.filter((m) => m.locationIds.includes(locationId)),
    waiting: rows.filter(
      (r) => r.entry.status === "completed" && r.entry.membershipId !== ws.membershipId,
    ).length,
  };
}

/** How long after their last day somebody is still offered in the form for forgotten hours. */
const LEAVER_DAYS = 60;

/** People of this property who left lately, newest first: their last hours may still be missing. */
export async function recentLeavers(ws: Workspace, locationId: string) {
  const supabase = await createClient();
  const { data } = await loaded(
    supabase
      .from("memberships")
      .select("id, ends_on")
      .eq("organisation_id", ws.organisation.id)
      .neq("status", "active")
      .gte("ends_on", addDays(londonToday(), -LEAVER_DAYS))
      .order("ends_on", { ascending: false }),
  );
  if (!data?.length) return [];
  const [former, { data: places }] = await Promise.all([
    listFormerPeople(ws),
    loaded(
      supabase
        .from("employee_assignments")
        .select("membership_id")
        .eq("location_id", locationId)
        .in(
          "membership_id",
          data.map((m) => m.id),
        ),
    ),
  ]);
  return data.flatMap((m) => {
    const person = former.find((p) => p.membershipId === m.id);
    return person && m.ends_on && places?.some((p) => p.membership_id === m.id)
      ? [{ membershipId: m.id, name: person.name, lastDay: m.ends_on }]
      : [];
  });
}
