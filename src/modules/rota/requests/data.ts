import { nameRepeatedDepartments } from "@/core/department-labels";
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { assertLoaded } from "@/lib/supabase/loaded";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Workspace } from "@/core/tenancy";
import { addDays, londonToday } from "@/core/time";
import { listFormerPeople, listTeam } from "@/core/people";
import { loadHolidayBalances } from "@/modules/rota/entitlement-data";
import {
  busyDays,
  OPEN_STATUSES,
  requestWindow,
  shiftsDuring,
  teamOverlap,
  type BusyDay,
  type MyRequest,
  type RequestKind,
  type RequestStatus,
} from "./logic";

export type RequestEvent = {
  id: string;
  event: string;
  note: string | null;
  internal: boolean;
  actorMembershipId: string | null;
  createdAt: string;
};

export type RequestItem = MyRequest & {
  membershipId: string;
  /** Leave type name; null for unavailability. */
  typeName: string | null;
  leaveKind: string | null;
  note: string | null;
  decisionNote: string | null;
  createdAt: string;
  events: RequestEvent[];
  /** The latest open question from a manager, when the status is clarification_requested. */
  question: string | null;
  /** Paid hours per day of a part-day leave request; null for a normal day or unavailability. */
  hours: number | null;
};

type LeaveRow = {
  id: string;
  membership_id: string;
  leave_type_id: string;
  kind: string;
  starts_on: string;
  ends_on: string;
  start_time: string | null;
  end_time: string | null;
  status: string;
  note: string | null;
  decision_note: string | null;
  recorded_by: string | null;
  hours_per_day: number | null;
  created_at: string;
};
type AvailabilityRow = {
  id: string;
  membership_id: string;
  weekday: number | null;
  starts_on: string | null;
  ends_on: string | null;
  start_time: string | null;
  end_time: string | null;
  status: string;
  note: string | null;
  decision_note: string | null;
  created_at: string;
};
type EventRow = {
  id: string;
  request_id: string;
  event: string;
  note: string | null;
  internal: boolean;
  actor_membership_id: string | null;
  created_at: string;
};

const LEAVE_COLUMNS =
  "id, membership_id, leave_type_id, kind, starts_on, ends_on, start_time, end_time, status, note, decision_note, recorded_by, hours_per_day, created_at";
const AVAILABILITY_COLUMNS =
  "id, membership_id, weekday, starts_on, ends_on, start_time, end_time, status, note, decision_note, created_at";
const EVENT_COLUMNS = "id, request_id, event, note, internal, actor_membership_id, created_at";

function toItems(
  leave: LeaveRow[],
  availability: AvailabilityRow[],
  events: EventRow[],
  typeName: Map<string, string>,
): RequestItem[] {
  const byRequest = new Map<string, RequestEvent[]>();
  for (const e of events)
    byRequest.set(e.request_id, [
      ...(byRequest.get(e.request_id) ?? []),
      {
        id: e.id,
        event: e.event,
        note: e.note,
        internal: e.internal,
        actorMembershipId: e.actor_membership_id,
        createdAt: e.created_at,
      },
    ]);
  const question = (id: string, status: string) =>
    status === "clarification_requested"
      ? ((byRequest.get(id) ?? []).filter((e) => e.event === "clarification_requested").at(-1)
          ?.note ?? null)
      : null;
  return [
    ...leave.map((l) => ({
      id: l.id,
      kind: "leave" as RequestKind,
      status: l.status as RequestStatus,
      membershipId: l.membership_id,
      startsOn: l.starts_on,
      endsOn: l.ends_on,
      weekday: null,
      startTime: l.start_time,
      endTime: l.end_time,
      recordedBy: l.recorded_by,
      typeName: typeName.get(l.leave_type_id) ?? null,
      leaveKind: l.kind,
      note: l.note,
      decisionNote: l.decision_note,
      createdAt: l.created_at,
      events: byRequest.get(l.id) ?? [],
      question: question(l.id, l.status),
      hours: l.hours_per_day === null ? null : Number(l.hours_per_day),
    })),
    ...availability.map((a) => ({
      id: a.id,
      kind: "unavailability" as RequestKind,
      status: a.status as RequestStatus,
      membershipId: a.membership_id,
      startsOn: a.starts_on,
      endsOn: a.ends_on,
      weekday: a.weekday,
      startTime: a.start_time,
      endTime: a.end_time,
      recordedBy: null,
      typeName: null,
      leaveKind: null,
      note: a.note,
      decisionNote: a.decision_note,
      createdAt: a.created_at,
      events: byRequest.get(a.id) ?? [],
      question: question(a.id, a.status),
      hours: null,
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** How many of each kind My requests reads (newest first). */
export const MY_REQUEST_LIMIT = 100;

/** The person's own requests, history, requestable types, balance and no-leave dates. */
export async function loadMyRequests(ws: Workspace) {
  const supabase = await createClient();
  const org = ws.organisation.id;
  const me = ws.membershipId;
  const today = londonToday();
  const [settingsRes, leave, availability, events, types, balances, blackouts, team, former] =
    await Promise.all([
      supabase
        .from("rota_settings")
        .select("availability_needs_approval")
        .eq("organisation_id", org)
        .maybeSingle(),
      supabase
        .from("leave_requests")
        .select(LEAVE_COLUMNS)
        .eq("organisation_id", org)
        .eq("membership_id", me)
        .order("created_at", { ascending: false })
        .limit(MY_REQUEST_LIMIT),
      supabase
        .from("availability")
        .select(AVAILABILITY_COLUMNS)
        .eq("organisation_id", org)
        .eq("membership_id", me)
        .order("created_at", { ascending: false })
        .limit(MY_REQUEST_LIMIT),
      fetchAll((from, to) =>
        supabase
          .from("leave_request_events")
          .select(EVENT_COLUMNS)
          .eq("organisation_id", org)
          .eq("membership_id", me)
          .order("created_at")
          .order("id")
          .range(from, to),
      ),
      supabase
        .from("leave_types")
        .select(
          "id, name, system_key, staff_can_request, archived_at, reason_required, reason_prompt, needs_approval, uses_allowance, pay_type",
        )
        .eq("organisation_id", org)
        .order("sort_order")
        .order("name"),
      loadHolidayBalances(supabase, org, [me], today).catch(() => new Map()),
      supabase
        .from("rota_events")
        .select("id, location_id, name, starts_on, ends_on")
        .eq("organisation_id", org)
        .eq("kind", "blackout")
        .gte("ends_on", today)
        .order("starts_on")
        .limit(10),
      listTeam(ws),
      listFormerPeople(ws),
    ]);
  // Never "no blackout dates" or "no requests" when they could not be read.
  assertLoaded(settingsRes, leave, availability, events, types, blackouts);
  const typeRows = types.data ?? [];
  const typeName = new Map(typeRows.map((x) => [x.id, x.name]));
  // An "I'm off sick" report still open (waiting or confirmed, not yet over).
  const sickType = typeRows.find((x) => x.system_key === "sick")?.id ?? null;
  const sick = ((leave.data ?? []) as LeaveRow[]).find(
    (l) =>
      sickType !== null &&
      l.leave_type_id === sickType &&
      (l.status === "pending" || l.status === "approved") &&
      l.ends_on >= today,
  );
  return {
    today,
    requests: toItems(
      (leave.data ?? []) as LeaveRow[],
      (availability.data ?? []) as AvailabilityRow[],
      (events.data ?? []) as EventRow[],
      typeName,
    ),
    requestable: typeRows.filter((x) => x.staff_can_request && !x.archived_at),
    balance: balances.get(me) ?? null,
    sickTypeActive: Boolean(sickType && typeRows.find((x) => x.id === sickType && !x.archived_at)),
    openSick: sick
      ? { id: sick.id, startsOn: sick.starts_on, endsOn: sick.ends_on, status: sick.status }
      : null,
    availabilityNeedsApproval: Boolean(settingsRes.data?.availability_needs_approval),
    blackouts: blackouts.data ?? [],
    names: new Map([...former, ...team].map((m) => [m.membershipId, m.name])),
  };
}

export type ReviewFilters = {
  department: string | null;
  person: string | null;
  from: string | null;
  to: string | null;
  /** A leave type id, "unavailability", or null for everything. */
  type: string | null;
  /** "open" (waiting or asked), "pending", "clarification_requested" or "decided". */
  status: "open" | "pending" | "clarification_requested" | "decided";
};

export type ReviewItem = RequestItem & {
  personName: string;
  departmentIds: string[];
  overlaps: { id: string; name: string; startsOn: string; endsOn: string; status: string }[];
  shifts: { id: string; startsAt: string; endsAt: string; locationId: string }[];
  busy: BusyDay[];
};

/** How many requests of each kind the review page reads. */
export const REVIEW_LIMIT = 60;

/**
 * Requests from the people this manager can manage (RLS: rota.manage and department scope),
 * never their own, with the history (internal notes included) and the cover view: colleagues
 * in the same departments off at the same time, the person's published shifts, busy days.
 */
export async function loadRequestsForReview(ws: Workspace, f: ReviewFilters) {
  const supabase = await createClient();
  const org = ws.organisation.id;
  const today = londonToday();
  const statuses =
    f.status === "open"
      ? [...OPEN_STATUSES]
      : f.status === "decided"
        ? ["approved", "declined"]
        : [f.status];
  const [team, former, assignmentsRes, departmentsRes, typesRes, locationsRes] = await Promise.all([
    listTeam(ws),
    listFormerPeople(ws),
    fetchAll((from, to) =>
      supabase
        .from("employee_assignments")
        .select("membership_id, location_id, department_id")
        .eq("organisation_id", org)
        .order("membership_id")
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("departments")
      .select("id, name, location_id")
      .eq("organisation_id", org)
      .is("archived_at", null)
      .order("name"),
    supabase.from("leave_types").select("id, name").eq("organisation_id", org).order("sort_order"),
    supabase.from("locations").select("id, name").eq("organisation_id", org),
  ]);
  const deptsOf = new Map<string, string[]>();
  const sitesOf = new Map<string, string[]>();
  for (const a of assignmentsRes.data ?? []) {
    if (a.department_id)
      deptsOf.set(a.membership_id, [...(deptsOf.get(a.membership_id) ?? []), a.department_id]);
    sitesOf.set(a.membership_id, [...(sitesOf.get(a.membership_id) ?? []), a.location_id]);
  }
  const people = f.department
    ? [...deptsOf.entries()].filter(([, d]) => d.includes(f.department!)).map(([m]) => m)
    : null;
  const wantLeave = f.type !== "unavailability";
  const wantUnavailability = f.type === null || f.type === "unavailability";
  const leaveTypeId = f.type && f.type !== "unavailability" ? f.type : null;
  const none = { data: [] as never[], error: null };

  let leaveQ = supabase
    .from("leave_requests")
    .select(LEAVE_COLUMNS)
    .eq("organisation_id", org)
    .in("status", statuses)
    .neq("membership_id", ws.membershipId);
  if (f.person) leaveQ = leaveQ.eq("membership_id", f.person);
  if (people) leaveQ = leaveQ.in("membership_id", people.length ? people : [ws.membershipId]);
  if (leaveTypeId) leaveQ = leaveQ.eq("leave_type_id", leaveTypeId);
  if (f.from) leaveQ = leaveQ.gte("ends_on", f.from);
  if (f.to) leaveQ = leaveQ.lte("starts_on", f.to);
  let avQ = supabase
    .from("availability")
    .select(AVAILABILITY_COLUMNS)
    .eq("organisation_id", org)
    .in("status", statuses)
    .neq("membership_id", ws.membershipId);
  if (f.person) avQ = avQ.eq("membership_id", f.person);
  if (people) avQ = avQ.in("membership_id", people.length ? people : [ws.membershipId]);
  if (f.from) avQ = avQ.or(`ends_on.is.null,ends_on.gte.${f.from}`);
  if (f.to) avQ = avQ.or(`starts_on.is.null,starts_on.lte.${f.to}`);
  const decidedOrder = f.status === "decided";
  const [leave, availability] = await Promise.all([
    wantLeave
      ? leaveQ
          .order(decidedOrder ? "decided_at" : "starts_on", { ascending: !decidedOrder })
          .limit(REVIEW_LIMIT)
      : Promise.resolve(none),
    wantUnavailability
      ? avQ.order("created_at", { ascending: !decidedOrder }).limit(REVIEW_LIMIT)
      : Promise.resolve(none),
  ]);
  const leaveRows = (leave.data ?? []) as LeaveRow[];
  const avRows = (availability.data ?? []) as AvailabilityRow[];
  const ids = [...leaveRows.map((l) => l.id), ...avRows.map((a) => a.id)];
  const typeName = new Map((typesRes.data ?? []).map((x) => [x.id, x.name]));
  const base = toItems(leaveRows, avRows, [], typeName);
  const windows = base.map((r) => requestWindow(r, today));
  const spanFrom = windows.reduce((m, w) => (w.from < m ? w.from : m), windows[0]?.from ?? today);
  const spanTo = windows.reduce((m, w) => (w.to > m ? w.to : m), windows[0]?.to ?? today);
  // Keep the cover look-ups to a sensible span (requests are at most 61 days each).
  const capTo = spanTo > addDays(spanFrom, 400) ? addDays(spanFrom, 400) : spanTo;
  const requesters = [...new Set(base.map((r) => r.membershipId))];

  const [eventsRes, othersRes, shiftsRes, rotaEventsRes, bankRes] = ids.length
    ? await Promise.all([
        fetchAll((from, to) =>
          supabase
            .from("leave_request_events")
            .select(EVENT_COLUMNS)
            .eq("organisation_id", org)
            .in("request_id", ids)
            .order("created_at")
            .order("id")
            .range(from, to),
        ),
        fetchAll((from, to) =>
          supabase
            .from("leave_requests")
            .select("id, membership_id, starts_on, ends_on, status")
            .eq("organisation_id", org)
            .in("status", ["approved", ...OPEN_STATUSES])
            .lte("starts_on", capTo)
            .gte("ends_on", spanFrom)
            .order("starts_on")
            .order("id")
            .range(from, to),
        ),
        fetchAll((from, to) =>
          supabase
            .from("shifts")
            .select("id, membership_id, location_id, starts_at, ends_at")
            .eq("organisation_id", org)
            .eq("status", "published")
            .in("membership_id", requesters)
            .gte("ends_at", `${spanFrom}T00:00:00Z`)
            .lt("starts_at", `${addDays(capTo, 2)}T00:00:00Z`)
            .order("starts_at")
            .order("id")
            .range(from, to),
        ),
        supabase
          .from("rota_events")
          .select("location_id, kind, name, starts_on, ends_on")
          .eq("organisation_id", org)
          .lte("starts_on", capTo)
          .gte("ends_on", spanFrom)
          .limit(200),
        supabase
          .from("bank_holidays")
          .select("holiday_on, name")
          .eq("organisation_id", org)
          .gte("holiday_on", spanFrom)
          .lte("holiday_on", capTo),
      ])
    : [none, none, none, none, none];

  const items = toItems(leaveRows, avRows, (eventsRes.data ?? []) as EventRow[], typeName);
  const name = new Map([...former, ...team].map((m) => [m.membershipId, m.name]));
  const others = (othersRes.data ?? []).map((o) => ({
    id: o.id,
    membershipId: o.membership_id,
    startsOn: o.starts_on,
    endsOn: o.ends_on,
    status: o.status,
  }));
  const shifts = (shiftsRes.data ?? []).map((s) => ({
    id: s.id,
    membershipId: s.membership_id,
    locationId: s.location_id,
    startsAt: s.starts_at,
    endsAt: s.ends_at,
  }));
  const rotaEvents = (rotaEventsRes.data ?? []).map((e) => ({
    name: e.name,
    kind: e.kind,
    startsOn: e.starts_on,
    endsOn: e.ends_on,
    locationId: e.location_id,
  }));
  const bank = (bankRes.data ?? []).map((b) => ({ on: b.holiday_on, name: b.name }));

  const review: ReviewItem[] = items.map((r) => {
    const window = requestWindow(r, today);
    const depts = deptsOf.get(r.membershipId) ?? [];
    const sameDept = new Set(
      [...deptsOf.entries()].filter(([, d]) => d.some((x) => depts.includes(x))).map(([m]) => m),
    );
    return {
      ...r,
      personName: name.get(r.membershipId) ?? "",
      departmentIds: depts,
      overlaps: teamOverlap(
        { id: r.id, membershipId: r.membershipId, ...window },
        others,
        sameDept,
      ).map((o) => ({
        id: o.id,
        name: name.get(o.membershipId) ?? "",
        startsOn: o.startsOn,
        endsOn: o.endsOn,
        status: o.status,
      })),
      shifts: shiftsDuring(shifts, r.membershipId, r, today).map((s) => ({
        id: s.id,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        locationId: s.locationId,
      })),
      busy: busyDays(window, rotaEvents, bank, sitesOf.get(r.membershipId) ?? []),
    };
  });
  return {
    today,
    items: review,
    // Reads that failed, so the page never says "nobody else is off" or "nothing to decide" for them.
    failed: {
      requests: Boolean(
        leave.error || availability.error || (f.department && assignmentsRes.error),
      ),
      overlaps: Boolean(othersRes.error || assignmentsRes.error),
      shifts: Boolean(shiftsRes.error),
      busy: Boolean(rotaEventsRes.error || bankRes.error || assignmentsRes.error),
      details: Boolean(eventsRes.error || departmentsRes.error || typesRes.error),
    },
    limited: leaveRows.length >= REVIEW_LIMIT || avRows.length >= REVIEW_LIMIT,
    departments: nameRepeatedDepartments(departmentsRes.data ?? [], locationsRes.data ?? []),
    leaveTypes: typesRes.data ?? [],
    people: team
      .filter((m) => m.membershipId !== ws.membershipId)
      .sort((a, b) => a.name.localeCompare(b.name, "en-GB"))
      .map((m) => ({ id: m.membershipId, name: m.name })),
    names: name,
  };
}
