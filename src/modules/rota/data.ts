import "server-only";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { can, type Workspace } from "@/core/tenancy";
import { addDays } from "@/core/time";
import { weekBounds, weekDays } from "./week";
import { REFERENCE_WEEKS, workingTimeWarnings, type WtWarning } from "./working-time";

export type RotaShift = {
  id: string;
  membership_id: string | null;
  department_id: string | null;
  starts_at: string;
  ends_at: string;
  break_minutes: number;
  role_label: string | null;
  notes: string | null;
  status: string;
};

/**
 * Everything the rota week needs for one property. All queries run under the
 * person's RLS: staff get the published rota and their own leave/availability;
 * managers also get drafts, the team's leave and availability, and warnings.
 */
export async function loadRotaWeek(ws: Workspace, locationId: string, monday: string) {
  const supabase = await createClient();
  const manager = can(ws, "rota.manage");
  const org = ws.organisation.id;
  const { startIso, endIso } = weekBounds(monday);
  // History for the 17-week average and the rest before Monday's first shift.
  const historyStart = manager
    ? weekBounds(addDays(monday, -7 * (REFERENCE_WEEKS - 1))).startIso
    : startIso;

  const [team, shiftsRes, leaveRes, availabilityRes, peopleRes, departmentsRes, claimsRes] =
    await Promise.all([
      listTeam(ws),
      supabase
        .from("shifts")
        .select(
          "id, membership_id, department_id, starts_at, ends_at, break_minutes, role_label, notes, status, location_id",
        )
        .eq("organisation_id", org)
        .gte("starts_at", historyStart)
        .lt("starts_at", endIso)
        .order("starts_at"),
      supabase
        .from("leave_requests")
        .select("id, membership_id, starts_on, ends_on, status, kind")
        .eq("organisation_id", org)
        .in("status", ["approved", "pending"])
        .lte("starts_on", addDays(monday, 6))
        .gte("ends_on", monday),
      supabase
        .from("availability")
        .select("membership_id, weekday, start_time, end_time, note")
        .eq("organisation_id", org),
      supabase
        .from("rota_people")
        .select("membership_id, wtr_opt_out, opt_out_signed_on, contracted_hours")
        .eq("organisation_id", org),
      supabase
        .from("departments")
        .select("id, name")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .is("archived_at", null)
        .order("name"),
      supabase
        .from("shift_claims")
        .select("id, shift_id, membership_id, status")
        .eq("organisation_id", org)
        .eq("status", "pending"),
    ]);

  const allShifts = shiftsRes.data ?? [];
  const weekShifts: RotaShift[] = allShifts.filter(
    (s) => s.location_id === locationId && s.starts_at >= startIso && s.starts_at < endIso,
  );
  const people = team
    .filter(
      (m) =>
        m.locationIds.includes(locationId) ||
        weekShifts.some((s) => s.membership_id === m.membershipId),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  const leave = leaveRes.data ?? [];
  const availability = availabilityRes.data ?? [];
  const settings = peopleRes.data ?? [];

  let warnings: WtWarning[] = [];
  if (manager) {
    const ids = new Set(people.map((p) => p.membershipId));
    warnings = workingTimeWarnings({
      weekStartIso: startIso,
      weekEndIso: endIso,
      shifts: allShifts
        .filter((s) => s.membership_id && ids.has(s.membership_id))
        .map((s) => ({
          id: s.id,
          membershipId: s.membership_id!,
          startsAt: s.starts_at,
          endsAt: s.ends_at,
          breakMinutes: s.break_minutes,
        })),
      optedOut: new Set(settings.filter((p) => p.wtr_opt_out).map((p) => p.membership_id)),
      leave: leave
        .filter((l) => l.status === "approved")
        .map((l) => ({ membershipId: l.membership_id, startsOn: l.starts_on, endsOn: l.ends_on })),
      unavailable: availability.map((a) => ({
        membershipId: a.membership_id,
        weekday: a.weekday,
        startTime: a.start_time,
        endTime: a.end_time,
      })),
    });
  }

  return {
    manager,
    days: weekDays(monday),
    people,
    shifts: weekShifts,
    openShifts: weekShifts.filter((s) => !s.membership_id),
    drafts: weekShifts.filter((s) => s.status === "draft").length,
    leave,
    availability,
    settings,
    departments: departmentsRes.data ?? [],
    claims: claimsRes.data ?? [],
    warnings,
  };
}
