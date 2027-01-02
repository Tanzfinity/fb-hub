import "server-only";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { fetchAll, fetchAllInWindows } from "@/lib/supabase/fetch-all";
import { listTeam } from "@/core/people";
import { can, type Workspace } from "@/core/tenancy";
import { addDays } from "@/core/time";
import { weekBounds, weekDays } from "./week";
import { asAnnounced } from "./announced";
import { coverage, type Cover } from "./planning";
import { planningScope, plansDepartment } from "./scope";
import { REFERENCE_WEEKS, workingTimeWarnings } from "./working-time";
import { visitorsAway, worksBeyond } from "./visitors-away";
import { withYoungWorkers, type RotaWarning, type YoungBand } from "./young-workers";

type BandRow = { membership_id: string; band: string; from_date: string; to_date: string };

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
  break_start: string | null;
  is_training: boolean;
  changed_since_publish: boolean;
  required_skill_id: string | null;
};

/** The signed-in manager's planning scope at a property (see scope.ts). */
export function managerScope(ws: Workspace, myAssignments: { department_id: string | null }[]) {
  return planningScope(
    can(ws, "locations.access_all") || can(ws, "departments.access_all"),
    myAssignments,
  );
}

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

  const none = Promise.resolve({ data: [] as never[] });
  const [
    team,
    shiftsRes,
    historyRes,
    leaveRes,
    availabilityRes,
    peopleRes,
    departmentsRes,
    claimsRes,
    requirementsRes,
    templatesRes,
    assignmentsRes,
    typesRes,
    bankRes,
    daysOffRes,
    profilesRes,
    removalsRes,
    bandsRes,
    away,
    spaRes,
  ] = await Promise.all([
    listTeam(ws),
    // This week's shifts at every property (people also work elsewhere).
    loaded(
      fetchAll((from, to) =>
        supabase
          .from("shifts")
          .select(
            "id, membership_id, department_id, starts_at, ends_at, break_minutes, break_start, role_label, notes, status, location_id, is_training, changed_since_publish, required_skill_id, published_version",
          )
          .eq("organisation_id", org)
          .gte("starts_at", startIso)
          .lt("starts_at", endIso)
          .order("starts_at")
          .order("id")
          .range(from, to),
      ),
    ),
    // Earlier weeks, only for the Working Time checks (managers).
    loaded(
      manager
        ? fetchAllInWindows(historyStart, startIso, 4, (a, b, from, to) =>
            supabase
              .from("shifts")
              .select("id, membership_id, starts_at, ends_at, break_minutes")
              .eq("organisation_id", org)
              .not("membership_id", "is", null)
              .gte("starts_at", a)
              .lt("starts_at", b)
              .order("starts_at")
              .order("id")
              .range(from, to),
          )
        : Promise.resolve({
            data: [] as {
              id: string;
              membership_id: string | null;
              starts_at: string;
              ends_at: string;
              break_minutes: number;
            }[],
            error: null,
          }),
    ),
    loaded(
      supabase
        .from("leave_requests")
        .select("id, membership_id, starts_on, ends_on, status, kind, leave_type_id")
        .eq("organisation_id", org)
        .in("status", ["approved", "pending", "clarification_requested"])
        .lte("starts_on", addDays(monday, 6))
        .gte("ends_on", monday),
    ),
    loaded(
      fetchAll((from, to) =>
        supabase
          .from("availability")
          .select("membership_id, weekday, start_time, end_time, note, starts_on, ends_on")
          .eq("organisation_id", org)
          .eq("status", "approved")
          .or(`starts_on.is.null,starts_on.lte.${addDays(monday, 6)}`)
          .or(`ends_on.is.null,ends_on.gte.${monday}`)
          .order("membership_id")
          .order("id")
          .range(from, to),
      ),
    ),
    loaded(
      supabase
        .from("rota_people")
        .select("membership_id, wtr_opt_out, opt_out_signed_on, contracted_hours")
        .eq("organisation_id", org),
    ),
    loaded(
      supabase
        .from("departments")
        .select("id, name, colour, kind")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .from("shift_claims")
        .select("id, shift_id, membership_id, status")
        .eq("organisation_id", org)
        .eq("status", "pending"),
    ),
    loaded(
      manager
        ? supabase
            .from("staffing_requirements")
            .select("id, weekday, start_time, end_time, headcount, department_id, role_label")
            .eq("organisation_id", org)
            .eq("location_id", locationId)
            .order("weekday")
            .order("start_time")
        : none,
    ),
    loaded(
      manager
        ? supabase
            .from("rota_templates")
            .select("id, name")
            .eq("organisation_id", org)
            .eq("location_id", locationId)
            .order("name")
        : none,
    ),
    loaded(
      supabase
        .from("employee_assignments")
        .select("membership_id, department_id, is_main_department")
        .eq("organisation_id", org)
        .eq("location_id", locationId),
    ),
    loaded(
      supabase
        .from("leave_types")
        .select(
          "id, name, archived_at, sort_order, system_key, pay_type, uses_allowance, reason_required, reason_prompt",
        )
        .eq("organisation_id", org)
        .order("sort_order"),
    ),
    loaded(
      supabase
        .from("bank_holidays")
        .select("holiday_on, name")
        .eq("organisation_id", org)
        .gte("holiday_on", monday)
        .lte("holiday_on", addDays(monday, 6)),
    ),
    loaded(
      supabase
        .from("rota_days_off")
        .select("membership_id, day")
        .eq("organisation_id", org)
        .gte("day", monday)
        .lte("day", addDays(monday, 6)),
    ),
    loaded(
      supabase
        .from("staff_profiles")
        .select("membership_id, job_title, employment_type")
        .eq("organisation_id", org),
    ),
    // Published shifts removed since the last publication (announced when it is published).
    loaded(
      manager
        ? supabase
            .from("shift_history")
            .select("id", { count: "exact", head: true })
            .eq("organisation_id", org)
            .eq("location_id", locationId)
            .eq("action", "cancelled")
            .eq("was_published", true)
            .is("announced_at", null)
            .gte("shift_starts_at", startIso)
            .lt("shift_starts_at", endIso)
        : Promise.resolve({ count: 0 }),
    ),
    // Under-16 / under-18 age bands for the young-worker warnings (never a date of birth).
    manager
      ? supabase.rpc("rota_young_workers", {
          p_org: org,
          p_from: monday,
          p_to: addDays(monday, 6),
        })
      : none,
    visitorsAway(ws, supabase, monday, addDays(monday, 6)),
    // Which departments run a spa, for their icon only: when it cannot be read they get people.
    ws.enabledModules.has("spa")
      ? supabase.from("spa_settings").select("department_id").eq("organisation_id", org)
      : none,
  ]);
  const awayLabel = (await getTranslations("rota"))("visitorAway");
  // Departments each person is assigned to at this property (main department first).
  const memberDepts = new Map<string, string[]>();
  for (const a of [...(assignmentsRes.data ?? [])].sort(
    (x, y) => Number(y.is_main_department) - Number(x.is_main_department),
  )) {
    if (a.department_id)
      memberDepts.set(a.membership_id, [
        ...(memberDepts.get(a.membership_id) ?? []),
        a.department_id,
      ]);
  }

  // Staff see each published shift as it was last announced (see announced.ts).
  const allShifts = (shiftsRes.data ?? []).map((s) => {
    const { published_version: _v, ...rest } = manager ? s : asAnnounced(s);
    void _v;
    return rest;
  });
  const weekShifts: RotaShift[] = allShifts.filter((s) => s.location_id === locationId);
  // A department manager plans only their own departments and team.
  const scope = managerScope(
    ws,
    (assignmentsRes.data ?? []).filter((a) => a.membership_id === ws.membershipId),
  );
  const inScope = (dept: string | null) => plansDepartment(scope, dept);
  const inTeam = (membershipId: string) =>
    !manager ||
    scope.all ||
    membershipId === ws.membershipId ||
    (memberDepts.get(membershipId) ?? []).some((d) => scope.departmentIds.includes(d)) ||
    weekShifts.some((s) => s.membership_id === membershipId && inScope(s.department_id));
  // Shifts of somebody who left or is suspended keep a row with their name, so they can be moved.
  const gone = await goneFromTeam(
    supabase,
    org,
    weekShifts.flatMap((s) =>
      s.membership_id &&
      !team.some((m) => m.membershipId === s.membership_id) &&
      (!manager || inScope(s.department_id))
        ? [s.membership_id]
        : [],
    ),
  );
  const people: RotaPerson[] = team
    .filter(
      (m) =>
        (m.locationIds.includes(locationId) ||
          weekShifts.some((s) => s.membership_id === m.membershipId)) &&
        inTeam(m.membershipId),
    )
    .map((m): RotaPerson => m)
    .concat(gone)
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  const spas = new Set((spaRes.data ?? []).map((s) => s.department_id));
  const departments = (departmentsRes.data ?? []).map((d) => ({ ...d, spa: spas.has(d.id) }));
  const plannable = departments.filter((d) => inScope(d.id));
  const typeNames = new Map((typesRes.data ?? []).map((t) => [t.id, t.name]));
  const leave = [
    ...(leaveRes.data ?? []).map((l) => ({
      ...l,
      type_name: typeNames.get(l.leave_type_id) ?? null,
    })),
    // Somebody from another property: the days only, and no record to open here (no id).
    ...away.days.map((l) => ({
      ...l,
      id: "",
      status: "approved",
      kind: "other",
      leave_type_id: null,
      type_name: awayLabel,
    })),
  ];
  const bankHolidays = new Map((bankRes.data ?? []).map((b) => [b.holiday_on, b.name]));
  const availability = [...(availabilityRes.data ?? []), ...away.unavailable];
  const settings = peopleRes.data ?? [];

  let warnings: RotaWarning[] = [];
  let bands: YoungBand[] = [];
  if (manager) {
    const ids = new Set(people.map((p) => p.membershipId));
    const wtShifts = [...(historyRes.data ?? []), ...allShifts]
      .filter((s) => s.membership_id && ids.has(s.membership_id))
      .map((s) => ({
        id: s.id,
        membershipId: s.membership_id!,
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        breakMinutes: s.break_minutes,
      }));
    const adult = workingTimeWarnings({
      weekStartIso: startIso,
      weekEndIso: endIso,
      shifts: wtShifts,
      optedOut: new Set(settings.filter((p) => p.wtr_opt_out).map((p) => p.membership_id)),
      leave: leave
        .filter((l) => l.status === "approved")
        .map((l) => ({ membershipId: l.membership_id, startsOn: l.starts_on, endsOn: l.ends_on })),
      unavailable: availability.map((a) => ({
        membershipId: a.membership_id,
        weekday: a.weekday,
        startTime: a.start_time,
        endTime: a.end_time,
        startsOn: a.starts_on,
        endsOn: a.ends_on,
      })),
    });
    // A failed band lookup shows the adult warnings only; saving re-checks and fails closed.
    bands = ((bandsRes.data as BandRow[] | null) ?? []).map((b) => ({
      membershipId: b.membership_id,
      band: b.band as YoungBand["band"],
      fromDate: b.from_date,
      toDate: b.to_date,
    }));
    warnings = withYoungWorkers({
      adult,
      shifts: wtShifts,
      bands,
      weekStartIso: startIso,
      weekEndIso: endIso,
    });
  }

  const days = weekDays(monday);
  const cover: Cover[] = manager
    ? coverage(
        days,
        (requirementsRes.data ?? []).map((r) => ({
          id: r.id,
          weekday: r.weekday,
          startTime: r.start_time,
          endTime: r.end_time,
          headcount: r.headcount,
          departmentId: r.department_id,
          roleLabel: r.role_label,
        })),
        weekShifts
          .filter((s) => !s.is_training)
          .map((s) => ({
            id: s.id,
            membershipId: s.membership_id ?? "",
            startsAt: s.starts_at,
            endsAt: s.ends_at,
            breakMinutes: s.break_minutes,
            departmentId: s.department_id,
            roleLabel: s.role_label,
          })),
      )
    : [];

  return {
    manager,
    cover,
    requirements: requirementsRes.data ?? [],
    templates: templatesRes.data ?? [],
    days,
    people,
    /** Everyone this person may plan for, at any property (for "+ Add person"). */
    team: team
      .filter((m) => inTeam(m.membershipId))
      .sort((a, b) => a.name.localeCompare(b.name, "en-GB")),
    shifts: weekShifts,
    openShifts: weekShifts.filter((s) => !s.membership_id),
    drafts: weekShifts.filter((s) => s.status === "draft").length,
    changed: weekShifts.filter((s) => s.status === "published" && s.changed_since_publish).length,
    published: weekShifts.filter((s) => s.status === "published").length,
    removals: removalsRes.count ?? 0,
    profiles: new Map(
      (profilesRes.data ?? []).map((p) => [
        p.membership_id,
        { jobTitle: p.job_title, employmentType: p.employment_type },
      ]),
    ),
    leave,
    bankHolidays,
    availability,
    /** "membershipId|YYYY-MM-DD" for each marked day off this week. */
    daysOff: new Set((daysOffRes.data ?? []).map((d) => `${d.membership_id}|${d.day}`)),
    /** Leave types a manager can record (not archived). */
    leaveTypes: (typesRes.data ?? [])
      .filter((x) => !x.archived_at)
      .map((x) => ({
        id: x.id,
        name: x.name,
        systemKey: x.system_key,
        payType: x.pay_type as "paid" | "unpaid" | "statutory",
        usesAllowance: x.uses_allowance,
        reasonRequired: x.reason_required,
        reasonPrompt: x.reason_prompt,
      })),
    settings,
    departments,
    /** Departments this person can plan (pickers); all of them for staff views. */
    plannable,
    scope,
    memberDepts,
    claims: claimsRes.data ?? [],
    warnings,
    /** Days away of people from another property could not be read: say so, they look free. */
    awayFailed: Boolean(away.error),
    /** Somebody here also works where this manager sees no shifts: the checks leave those hours out. */
    hoursElsewhere: manager && people.some((p) => worksBeyond(ws, p.locationIds)),
    /** Under-16 / under-18 bands this week (managers only; never a date of birth). */
    bands,
  };
}

/** A row on the rota. `gone`: they left or are suspended, so they can be given no more work. */
export type RotaPerson = {
  membershipId: string;
  userId: string;
  name: string;
  locationIds: string[];
  gone?: boolean;
};

/** The people behind these memberships who are not in the team any more, named as such. */
export async function goneFromTeam(
  supabase: Awaited<ReturnType<typeof createClient>>,
  org: string,
  membershipIds: string[],
): Promise<RotaPerson[]> {
  const ids = [...new Set(membershipIds)];
  if (!ids.length) return [];
  const { data: rows } = await loaded(
    supabase
      .from("memberships")
      .select("id, user_id, status, ends_on")
      .eq("organisation_id", org)
      .in("id", ids),
  );
  const { data: profiles } = await loaded(
    supabase
      .from("profiles")
      .select("id, full_name")
      .in(
        "id",
        (rows ?? []).map((r) => r.user_id),
      ),
  );
  const t = await getTranslations("common");
  const byUser = new Map((profiles ?? []).map((p) => [p.id, p.full_name]));
  return ids.map((id) => {
    const row = (rows ?? []).find((r) => r.id === id);
    const name = (row && byUser.get(row.user_id)) || t("formerColleague");
    // An erased person is called "Former colleague": nothing to add to that.
    const label =
      !row || name === t("formerColleague") ? "name" : row.ends_on ? "left" : "suspended";
    return {
      membershipId: id,
      userId: row?.user_id ?? "",
      name:
        label === "left"
          ? t("leftName", { name })
          : label === "suspended"
            ? t("suspendedName", { name })
            : name,
      locationIds: [],
      gone: true,
    };
  });
}

/**
 * What ranking people for a shift needs: the people at a property, their shifts
 * around the week, approved leave, availability and Working Time settings.
 */
export async function candidateContext(ws: Workspace, locationId: string, monday: string) {
  const supabase = await createClient();
  const org = ws.organisation.id;
  const { startIso, endIso } = weekBounds(monday);
  const from = new Date(new Date(startIso).getTime() - 24 * 3600 * 1000).toISOString();
  const to = new Date(new Date(endIso).getTime() + 24 * 3600 * 1000).toISOString();
  const [team, shiftsRes, leaveRes, availabilityRes, settingsRes, away] = await Promise.all([
    listTeam(ws),
    loaded(
      fetchAll((a, b) =>
        supabase
          .from("shifts")
          .select("id, membership_id, starts_at, ends_at, break_minutes")
          .eq("organisation_id", org)
          .not("membership_id", "is", null)
          .gte("ends_at", from)
          .lt("starts_at", to)
          .order("starts_at")
          .order("id")
          .range(a, b),
      ),
    ),
    loaded(
      supabase
        .from("leave_requests")
        .select("membership_id, starts_on, ends_on")
        .eq("organisation_id", org)
        .eq("status", "approved")
        .lte("starts_on", addDays(monday, 7))
        .gte("ends_on", addDays(monday, -1)),
    ),
    loaded(
      fetchAll((a, b) =>
        supabase
          .from("availability")
          .select("membership_id, weekday, start_time, end_time, starts_on, ends_on")
          .eq("organisation_id", org)
          .eq("status", "approved")
          .or(`starts_on.is.null,starts_on.lte.${addDays(monday, 7)}`)
          .or(`ends_on.is.null,ends_on.gte.${addDays(monday, -1)}`)
          .order("membership_id")
          .order("id")
          .range(a, b),
      ),
    ),
    loaded(
      supabase
        .from("rota_people")
        .select("membership_id, wtr_opt_out, contracted_hours")
        .eq("organisation_id", org),
    ),
    visitorsAway(ws, supabase, addDays(monday, -1), addDays(monday, 7)),
  ]);
  const people = team
    .filter((m) => m.locationIds.includes(locationId))
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  const settings = settingsRes.data ?? [];
  return {
    people,
    awayFailed: Boolean(away.error),
    weekStartIso: startIso,
    weekEndIso: endIso,
    shifts: (shiftsRes.data ?? []).map((s) => ({
      id: s.id,
      membershipId: s.membership_id!,
      startsAt: s.starts_at,
      endsAt: s.ends_at,
      breakMinutes: s.break_minutes,
    })),
    leave: [...(leaveRes.data ?? []), ...away.days].map((l) => ({
      membershipId: l.membership_id,
      startsOn: l.starts_on,
      endsOn: l.ends_on,
    })),
    unavailable: [...(availabilityRes.data ?? []), ...away.unavailable].map((a) => ({
      membershipId: a.membership_id,
      weekday: a.weekday,
      startTime: a.start_time,
      endTime: a.end_time,
      startsOn: a.starts_on,
      endsOn: a.ends_on,
    })),
    optedOut: new Set(settings.filter((p) => p.wtr_opt_out).map((p) => p.membership_id)),
    contracted: new Map(settings.map((p) => [p.membership_id, p.contracted_hours])),
  };
}
