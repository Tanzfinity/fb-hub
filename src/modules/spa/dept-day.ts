import "server-only";
import { cache } from "react";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { can, type Workspace } from "@/core/tenancy";
import { londonLocalToIso, londonToday } from "@/core/time";
import { DIARY_COLUMNS, fromDiaryRow, loadDiaryFrame, londonWindow, type DiaryRow } from "./data";
import {
  isLive,
  londonTime,
  dayMinutes,
  startsOn,
  type DiaryAppointment,
  type DiaryBlock,
  type DiaryRoom,
  type DiaryTreatment,
} from "./diary";

/**
 * Today at one spa (the first panel of a spa's department home, and the cards under it). Five
 * reads, all side by side, none for the whole business: names and rooms come inside the
 * appointments. Everything runs under the person's own RLS. If any read fails the day is
 * `failed`, so a card never shows a half-read diary. No health answers, contact details, notes
 * or prices are read here: only what the diary page already shows.
 */
export type Loaded<T> = { data: T; error: null } | { data: null; error: "hidden" | "failed" };

export type SpaDayAppointment = DiaryAppointment & {
  bookingId: string;
  /** Minutes to get the room ready afterwards, as stored when it was booked. */
  turnoverMinutes: number;
  therapistName: string | null;
  treatmentName: string | null;
  roomName: string | null;
  /** False for a session booked without a therapist (the thermal suite). */
  needsTherapist: boolean;
};

export type TherapistShift = {
  id: string;
  therapistId: string;
  startsAt: string;
  endsAt: string;
  breakMinutes: number;
  breakStart: string | null;
  /** Not published yet, so not counted as working time. */
  draft: boolean;
};

export type SpaDay = {
  day: string;
  /** Everything on the day, cancelled and no-show ones too (see `splitCancelled`). */
  appointments: SpaDayAppointment[];
  /** Therapists of this spa (and anyone else with an appointment today), by name. */
  therapists: { id: string; name: string | null }[];
  /** Null when the person may not see the rota: say nothing about shifts, not "no shift". */
  shifts: TherapistShift[] | null;
  /** Therapists on approved leave today, as far as the person may see. */
  onLeave: ReadonlySet<string>;
  /** Closed all day today (a closure day). */
  closed: boolean;
  /** Today's opening hours; null when the spa has none set (always open). */
  openHours: { opens: string; closes: string }[] | null;
  /** Blocked time touching today, for a room or a therapist. */
  blocks: DiaryBlock[];
  /** The spa's rooms in use, by name. */
  rooms: DiaryRoom[];
  /** Its treatments, archived ones too, by name. */
  treatments: DiaryTreatment[];
};

type ProfileName = {
  full_name: string | null;
  preferred_name: string | null;
};
type Member = { profile: ProfileName | null } | null;
type AppointmentRow = DiaryRow & {
  therapist: Member;
  treatment: { name: string; needs_therapist: boolean } | null;
  room: { name: string } | null;
};
type LinkRow = { membership_id: string; member: (Member & { status: string }) | null };

const NAME = "profile:profiles!memberships_user_id_fkey(full_name, preferred_name)";
const APPOINTMENT_COLUMNS = `${DIARY_COLUMNS}, therapist:memberships!spa_appointments_therapist_id_organisation_id_fkey(${NAME}), treatment:spa_treatments!spa_appointments_treatment_id_location_id_fkey(name, needs_therapist), room:spa_rooms!spa_appointments_room_id_location_id_fkey(name)`;
const LINK_COLUMNS = `membership_id, member:memberships!spa_therapist_treatments_membership_id_organisation_id_fkey(status, ${NAME}), spa_treatments!inner(location_id)`;

/** Null only when the person could not be read; somebody with no name gets the `unnamed` label. */
const nameIn = (m: Member, unnamed: string) =>
  m?.profile ? m.profile.preferred_name || m.profile.full_name || unnamed : null;

function failed(what: string, error: { code?: string; message?: string } | null) {
  console.error(`spa day ${what} failed`, error?.code ?? "", error?.message ?? "");
  return { data: null, error: "failed" } as const;
}

/** The spa module on, and any of the permissions the spa's own tables accept. */
const seesSpa = (ws: Workspace) =>
  ws.enabledModules.has("spa") &&
  (["spa.view", "spa.book", "spa.manage", "spa.consult"] as const).some((p) => can(ws, p));

/**
 * The property whose spa this department runs, or null when it runs none. The link in
 * `spa_settings.department_id` is the only sign that a department is a spa: never its name or
 * kind. A department linked at several properties opens on its own property (`departments.
 * location_id`), then one the person is assigned to, then the lowest id, so it never changes
 * between visits.
 */
export const spaLinkFor = cache(
  async (
    ws: Workspace,
    deptId: string,
  ): Promise<{ ok: true; locationId: string | null } | { ok: false }> => {
    if (!seesSpa(ws)) return { ok: true, locationId: null };
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("spa_settings")
      .select(
        "location_id, department:departments!spa_settings_department_id_organisation_id_fkey(location_id)",
      )
      .eq("organisation_id", ws.organisation.id)
      .eq("department_id", deptId)
      .order("location_id");
    if (error || !data) {
      failed("link", error);
      return { ok: false };
    }
    const rows = data as unknown as {
      location_id: string;
      department: { location_id: string | null } | null;
    }[];
    const link =
      rows.find((r) => r.location_id === r.department?.location_id) ??
      rows.find((r) => ws.assignedLocationIds.has(r.location_id)) ??
      rows[0];
    return { ok: true, locationId: link?.location_id ?? null };
  },
);

/** Today at the spa. Cached per request, so every spa card on a page shares these reads. */
export const loadSpaDay = cache(
  async (ws: Workspace, locationId: string, day: string): Promise<Loaded<SpaDay>> => {
    if (!seesSpa(ws)) return { data: null, error: "hidden" };
    const org = ws.organisation.id;
    const { start, end } = londonWindow(day, 1);
    const rota = ws.enabledModules.has("rota") && (can(ws, "rota.view") || can(ws, "rota.manage"));
    const none = Promise.resolve({ data: [] as never[], error: null });
    const supabase = await createClient();
    const [appointments, links, shifts, frame, leave, away] = await Promise.all([
      fetchAll<AppointmentRow>(
        (from, to) =>
          supabase
            .from("spa_appointments")
            .select(APPOINTMENT_COLUMNS)
            .eq("organisation_id", org)
            .eq("location_id", locationId)
            .gt("ends_at", start)
            .lt("starts_at", end)
            .order("starts_at")
            .order("id")
            .range(from, to) as unknown as PromiseLike<{
            data: AppointmentRow[] | null;
            error: null;
          }>,
      ),
      // Only the therapists of treatments at this property.
      fetchAll<LinkRow>(
        (from, to) =>
          supabase
            .from("spa_therapist_treatments")
            .select(LINK_COLUMNS)
            .eq("organisation_id", org)
            .eq("spa_treatments.location_id", locationId)
            .order("membership_id")
            .order("treatment_id")
            .range(from, to) as unknown as PromiseLike<{ data: LinkRow[] | null; error: null }>,
      ),
      // The property's shifts today; other people's are dropped below once the therapists are known.
      rota
        ? supabase
            .from("shifts")
            .select("id, membership_id, starts_at, ends_at, break_minutes, break_start, status")
            .eq("organisation_id", org)
            .eq("location_id", locationId)
            .not("membership_id", "is", null)
            .gte("starts_at", new Date(Date.parse(start) - 16 * 3600_000).toISOString())
            .lt("starts_at", end)
            .gt("ends_at", start)
            .order("starts_at")
            .order("id")
        : none,
      // Blocked time, rooms, opening hours and closures.
      loadDiaryFrame(ws, supabase, locationId, day, 1),
      rota
        ? supabase
            .from("leave_requests")
            .select("membership_id")
            .eq("organisation_id", org)
            .eq("status", "approved")
            .lte("starts_on", day)
            .gte("ends_on", day)
        : none,
      // Leave of a therapist from another property: only their days, never the kind or the reason.
      rota && can(ws, "rota.manage")
        ? supabase.rpc("rota_visitors_away", { p_org: org, p_from: day, p_to: day })
        : none,
    ]);
    const error = appointments.error ?? links.error ?? shifts.error ?? leave.error ?? away.error;
    if (
      error ||
      !appointments.data ||
      !links.data ||
      !shifts.data ||
      !frame ||
      !leave.data ||
      !away.data
    )
      return failed("read", error);

    const t = await getTranslations("common");
    const nameOf = (m: Member) => nameIn(m, t("unnamedColleague"));
    const people = new Map<string, string | null>();
    for (const l of links.data)
      if (l.member?.status === "active") people.set(l.membership_id, nameOf(l.member));
    for (const a of appointments.data)
      if (a.therapist_id && !people.has(a.therapist_id))
        people.set(a.therapist_id, nameOf(a.therapist));
    return {
      data: {
        day,
        appointments: appointments.data.map(({ therapist, treatment, room, ...a }) => ({
          ...fromDiaryRow(a),
          bookingId: a.booking_id,
          turnoverMinutes: a.turnover_minutes,
          therapistName: nameOf(therapist),
          treatmentName: treatment?.name ?? null,
          roomName: room?.name ?? null,
          needsTherapist: treatment?.needs_therapist ?? true,
        })),
        therapists: [...people]
          .map(([id, name]) => ({ id, name }))
          .sort(
            (a, b) =>
              (a.name ?? "\uffff").localeCompare(b.name ?? "\uffff", "en-GB") ||
              a.id.localeCompare(b.id),
          ),
        shifts: rota
          ? shifts.data
              .filter((s) => people.has(s.membership_id!))
              .map((s) => ({
                id: s.id,
                therapistId: s.membership_id!,
                startsAt: s.starts_at,
                endsAt: s.ends_at,
                breakMinutes: s.break_minutes,
                breakStart: s.break_start?.slice(0, 5) ?? null,
                draft: s.status !== "published",
              }))
          : null,
        onLeave: new Set(
          [...leave.data, ...away.data.filter((a) => a.kind === "leave")]
            .map((l) => l.membership_id)
            .filter((id) => people.has(id)),
        ),
        closed: frame.closedOn(day),
        openHours: frame.hoursOn(day),
        blocks: frame.blocks,
        rooms: frame.rooms,
        treatments: frame.treatments,
      },
      error: null,
    };
  },
);

// Pure helpers for the panel and the other spa cards ---------------------------------------------

/** Active appointments, and cancelled or no-show ones apart so they are never mixed up. */
export function splitCancelled<T extends DiaryAppointment>(list: T[]) {
  return { live: list.filter(isLive), cancelled: list.filter((a) => !isLive(a)) };
}

export type Arrival = {
  bookingId: string;
  /** The booking's first appointment today. */
  appointment: SpaDayAppointment;
  /** Whole minutes past the start; 0 when not late. */
  lateMinutes: number;
};

/**
 * Guests not checked in yet, one entry per booking (a guest with two treatments arrives once).
 * `late` started already, longest wait first; `next` is still to come, soonest first. A booking
 * with any appointment checked in or completed has arrived.
 */
export function arrivals(list: SpaDayAppointment[], now: number) {
  const byBooking = new Map<string, SpaDayAppointment[]>();
  // One that began the evening before is in the day's diary, but nobody is expected for it today.
  const today = londonToday(new Date(now));
  for (const a of list.filter((x) => isLive(x) && startsOn(x, today)))
    byBooking.set(a.bookingId, [...(byBooking.get(a.bookingId) ?? []), a]);
  const next: Arrival[] = [];
  const late: Arrival[] = [];
  for (const [bookingId, lines] of byBooking) {
    if (lines.some((a) => a.status !== "booked")) continue;
    const appointment = lines.reduce((m, a) =>
      Date.parse(a.starts_at) < Date.parse(m.starts_at) ? a : m,
    );
    const lateMinutes = Math.max(0, Math.floor((now - Date.parse(appointment.starts_at)) / 60_000));
    (lateMinutes > 0 ? late : next).push({ bookingId, appointment, lateMinutes });
  }
  const byStart = (a: Arrival, b: Arrival) =>
    Date.parse(a.appointment.starts_at) - Date.parse(b.appointment.starts_at) ||
    a.bookingId.localeCompare(b.bookingId);
  return { next: next.sort(byStart), late: late.sort(byStart) };
}

export type Span = { from: string; to: string };
export type TherapistTime = {
  id: string;
  name: string | null;
  /**
   * `free` has `gaps` (maybe none: fully booked). Every other state means free time is not known
   * or there is none, and says why: never "free all day" for someone who is not working.
   */
  state: "free" | "noShift" | "unpublished" | "onLeave" | "closed" | "rotaHidden";
  gaps: Span[];
  /** Break minutes with no time planned: they still have to come out of the gaps. */
  untimedBreak: number;
};

type Range = [number, number];

/** `from` less `cut`, as ranges in time order. */
function subtract(from: Range[], cut: Range[]): Range[] {
  let left = from;
  for (const [a, b] of cut)
    left = left.flatMap(([x, y]): Range[] =>
      b <= x || a >= y
        ? [[x, y]]
        : (
            [
              [x, Math.min(a, y)],
              [Math.max(b, x), y],
            ] as Range[]
          ).filter(([p, q]) => q > p),
    );
  return left;
}

/** When a planned break falls inside the shift (after midnight for an overnight shift). */
function breakRange(s: TherapistShift): Range | null {
  if (s.breakMinutes <= 0 || !s.breakStart) return null;
  const start = Date.parse(s.startsAt);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" });
  for (const date of new Set([day.format(start), day.format(Date.parse(s.endsAt))])) {
    const at = Date.parse(londonLocalToIso(`${date}T${s.breakStart}`)!);
    if (at >= start && at < Date.parse(s.endsAt)) return [at, at + s.breakMinutes * 60_000];
  }
  return null;
}

/**
 * Each therapist's free time from `now` on: published shift, less appointments (with the room's
 * turnover, as the booking rule counts it), less blocked time, less the planned break, less closed hours. Gaps
 * shorter than `minMinutes` are left out.
 */
export function therapistTime(day: SpaDay, now: number, minMinutes = 15): TherapistTime[] {
  const { start, end } = londonWindow(day.day, 1);
  const from = Math.max(now, Date.parse(start));
  const open: Range[] = day.openHours
    ? day.openHours.map((h) => [
        Date.parse(londonLocalToIso(`${day.day}T${h.opens}`)!),
        Date.parse(londonLocalToIso(`${day.day}T${h.closes}`)!),
      ])
    : [[Date.parse(start), Date.parse(end)]];
  return day.therapists.map(({ id, name }): TherapistTime => {
    const none = (state: TherapistTime["state"]) => ({
      id,
      name,
      state,
      gaps: [],
      untimedBreak: 0,
    });
    if (day.closed || open.length === 0) return none("closed");
    if (day.onLeave.has(id)) return none("onLeave");
    if (!day.shifts) return none("rotaHidden");
    const mine = day.shifts.filter((s) => s.therapistId === id);
    const published = mine.filter((s) => !s.draft);
    if (!published.length) return none(mine.length ? "unpublished" : "noShift");
    // Free inside the shifts = open hours less everything outside the shifts.
    const working = published.map((s): Range => [Date.parse(s.startsAt), Date.parse(s.endsAt)]);
    const off = subtract([[from, Date.parse(end)]], working);
    const busy = day.appointments
      .filter((a) => a.therapist_id === id && isLive(a))
      .map((a): Range => [
        Date.parse(a.starts_at),
        Date.parse(a.ends_at) + a.turnoverMinutes * 60_000,
      ]);
    for (const b of day.blocks)
      if (b.therapist_id === id) busy.push([Date.parse(b.starts_at), Date.parse(b.ends_at)]);
    const breaks = published.map((s) => ({ s, range: breakRange(s) }));
    const gaps = subtract(open, [
      [-Infinity, from],
      ...off,
      ...busy,
      ...breaks.flatMap(({ range }) => (range ? [range] : [])),
    ])
      .filter(([a, b]) => b - a >= minMinutes * 60_000)
      .sort((a, b) => a[0] - b[0])
      .map(([a, b]) => ({ from: new Date(a).toISOString(), to: new Date(b).toISOString() }));
    return {
      id,
      name,
      state: "free",
      gaps,
      untimedBreak: breaks
        .filter(({ s, range }) => !range && Date.parse(s.endsAt) > from)
        .reduce((n, { s }) => n + s.breakMinutes, 0),
    };
  });
}

/**
 * The hours the calendar covers: 08:00 to 20:00, stretched to fit bookings, shifts and opening hours.
 * Blocked time stretches them only when none of it would show: a room closed all day, or from
 * closing time on, does not need the night drawn.
 */
export function diaryHours(
  day: Pick<SpaDay, "day" | "shifts"> & Partial<Pick<SpaDay, "openHours" | "blocks">>,
  appointments: DiaryAppointment[],
): { dayStart: string; dayEnd: string } {
  const { start, end } = londonWindow(day.day, 1);
  const spans = [
    ...appointments.map((a) => [a.starts_at, a.ends_at]),
    ...(day.shifts ?? []).map((s) => [s.startsAt, s.endsAt]),
  ];
  let first = 8;
  let last = 20;
  for (const [a, b] of spans) {
    first = Math.min(
      first,
      Date.parse(a) <= Date.parse(start) ? 0 : Number(londonTime(a).slice(0, 2)),
    );
    const [h, m] = londonTime(b).split(":").map(Number);
    last = Math.max(last, Date.parse(b) >= Date.parse(end) ? 24 : h + (m > 0 ? 1 : 0));
  }
  for (const h of day.openHours ?? []) {
    first = Math.min(first, Number(h.opens.slice(0, 2)));
    last = Math.max(last, Math.ceil(Number(h.closes.slice(0, 2)) + Number(h.closes.slice(3)) / 60));
  }
  const [shownFrom, shownTo] = [first * 60, last * 60];
  for (const b of day.blocks ?? []) {
    const from = dayMinutes(b.starts_at, day.day);
    const to = dayMinutes(b.ends_at, day.day);
    if (to <= shownFrom) first = Math.min(first, Math.floor(from / 60));
    if (from >= shownTo) last = Math.max(last, Math.ceil(to / 60));
  }
  const hhmm = (h: number) => `${String(h).padStart(2, "0")}:00`;
  return { dayStart: hhmm(first), dayEnd: hhmm(last) };
}
