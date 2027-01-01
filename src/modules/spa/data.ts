import "server-only";
import { partFailed } from "@/lib/log";
import { getTranslations } from "next-intl/server";
import type { Supabase } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import { addDays, londonLocalToIso } from "@/core/time";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Database } from "@/lib/supabase/database.types";
import { contactOutcome, wordFilter, type BookingWord } from "./booking";
import type { DiaryAppointment, DiaryBlock, DiaryRoom, DiaryTreatment } from "./diary";
import type { ConsultQuestion } from "./schemas";
import { loaded } from "@/lib/supabase/loaded";

type T<N extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][N]["Row"];
export type SpaRoom = T<"spa_rooms">;
export type SpaTreatment = T<"spa_treatments">;
export type SpaSettings = T<"spa_settings">;
export type SpaAppointment = T<"spa_appointments">;
export type Person = { id: string; name: string };

/** Display names for user ids (RLS: people in the caller's organisations). */
async function loadNames(supabase: Supabase, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  const t = await getTranslations("common");
  // "" is for a record whose person was erased: it has no id any more.
  const names = new Map([["", t("formerColleague")]]);
  if (!unique.length) return { names, failed: false };
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, preferred_name")
    .in("id", unique);
  if (!error) for (const id of unique) names.set(id, t("formerColleague"));
  for (const p of data ?? [])
    names.set(p.id, p.preferred_name || p.full_name || t("unnamedColleague"));
  return { names, failed: Boolean(error) };
}

/** What the diary reads of an appointment, with whether the guest has confirmed the booking. */
export const DIARY_COLUMNS =
  "id, starts_at, ends_at, status, source, clash, therapist_id, room_id, treatment_id, unmapped_code, guest_name, booking_id, turnover_minutes, booking:spa_bookings!spa_appointments_booking_fk(confirmed_at)";
export type DiaryRow = Omit<DiaryAppointment, "confirmed"> & {
  booking: { confirmed_at: string | null } | null;
};
export function fromDiaryRow<R extends DiaryRow>({ booking, ...a }: R) {
  return { ...a, confirmed: Boolean(booking?.confirmed_at) };
}

/** Start (inclusive) and end (exclusive) of London days `from` .. `from + days - 1`, in UTC. */
export function londonWindow(from: string, days: number) {
  return {
    start: londonLocalToIso(`${from}T00:00`) ?? `${from}T00:00:00Z`,
    end: londonLocalToIso(`${addDays(from, days)}T00:00`) ?? `${addDays(from, days)}T00:00:00Z`,
  };
}

/** Rooms and treatments at a property (archived ones too, flagged), and its settings row. */
export async function loadSetupLists(ws: Workspace, supabase: Supabase, locationId: string) {
  const org = ws.organisation.id;
  const [rooms, treatments, settings] = await Promise.all([
    supabase
      .from("spa_rooms")
      .select("*")
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .order("name")
      .order("id"),
    supabase
      .from("spa_treatments")
      .select("*")
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .order("name")
      .order("id"),
    supabase
      .from("spa_settings")
      .select("*")
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .maybeSingle(),
  ]);
  return {
    failed: Boolean(rooms.error || treatments.error || settings.error),
    roomsFailed: Boolean(rooms.error),
    rooms: (rooms.data ?? []) as SpaRoom[],
    treatments: (treatments.data ?? []) as SpaTreatment[],
    settings: (settings.data ?? null) as SpaSettings | null,
  };
}

/** Therapists: members with at least one treatment linked at this business, with names. */
export async function loadTherapists(ws: Workspace, supabase: Supabase) {
  const links = await fetchAll<{ membership_id: string; treatment_id: string }>((from, to) =>
    supabase
      .from("spa_therapist_treatments")
      .select("membership_id, treatment_id")
      .eq("organisation_id", ws.organisation.id)
      .order("membership_id")
      .order("treatment_id")
      .range(from, to),
  );
  const { failed, people } = await loadPeople(
    ws,
    supabase,
    (links.data ?? []).map((l) => l.membership_id),
  );
  return {
    failed: Boolean(links.error) || failed,
    therapists: people,
    links: links.data ?? [],
  };
}

/** The names of these members, in name order, whether or not they still give treatments. */
export async function loadPeople(ws: Workspace, supabase: Supabase, memberIds: string[]) {
  const ids = [...new Set(memberIds)];
  const members = ids.length
    ? await supabase
        .from("memberships")
        .select("id, user_id")
        .eq("organisation_id", ws.organisation.id)
        .in("id", ids)
    : { data: [] as { id: string; user_id: string }[], error: null };
  const { names, failed: namesFailed } = await loadNames(
    supabase,
    (members.data ?? []).map((m) => m.user_id),
  );
  const people: Person[] = (members.data ?? [])
    .map((m) => ({ id: m.id, name: names.get(m.user_id) ?? "—" }))
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  return { failed: Boolean(members.error) || namesFailed, people };
}

/** Everyone in the business who could be a therapist (for linking treatments in set-up). */
export async function loadMembers(ws: Workspace, supabase: Supabase): Promise<Person[]> {
  const { data } = await loaded(
    fetchAll<{ id: string; user_id: string }>((from, to) =>
      supabase
        .from("memberships")
        .select("id, user_id")
        .eq("organisation_id", ws.organisation.id)
        .is("deleted_at", null)
        .order("id")
        .range(from, to),
    ),
  );
  const { names } = await loadNames(
    supabase,
    (data ?? []).map((m) => m.user_id),
  );
  return (data ?? [])
    .map((m) => ({ id: m.id, name: names.get(m.user_id) ?? "—" }))
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
}

/** Appointments at a property with any part between two instants (RLS limits them to the person's departments). */
export async function loadAppointments(
  ws: Workspace,
  supabase: Supabase,
  locationId: string,
  window: { start: string; end: string },
  therapistId?: string,
) {
  const read = await fetchAll<DiaryRow>((from, to) => {
    let q = supabase
      .from("spa_appointments")
      .select(DIARY_COLUMNS)
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", locationId)
      // Also one that began the evening before and ends on this day, as blocked time is read.
      .gt("ends_at", window.start)
      .lt("starts_at", window.end);
    if (therapistId) q = q.eq("therapist_id", therapistId);
    return q.order("starts_at").order("id").range(from, to) as unknown as PromiseLike<{
      data: DiaryRow[] | null;
      error: null;
    }>;
  });
  return { ...read, data: read.data?.map((a): DiaryAppointment => fromDiaryRow(a)) ?? null };
}

export type OpenHours = { opens: string; closes: string };
export type DiaryFrame = {
  blocks: DiaryBlock[];
  rooms: DiaryRoom[];
  treatments: DiaryTreatment[];
  /** Closed all day (a closure day) on that London date. */
  closedOn: (date: string) => boolean;
  /** That date's opening hours; null when the spa has none set (always open). */
  hoursOn: (date: string) => OpenHours[] | null;
};

/**
 * What the diary is drawn on: blocked time, rooms, treatments, opening hours and closure days for London
 * days `from` .. `from + days - 1`, in one request. Null when it could not be read, so a screen
 * never shows blocked or closed time as free.
 */
export async function loadDiaryFrame(
  ws: Workspace,
  supabase: Supabase,
  locationId: string,
  from: string,
  days: number,
): Promise<DiaryFrame | null> {
  const window = londonWindow(from, days);
  const { data, error } = (await supabase
    .from("locations")
    .select(
      "id, spa_blocks(id, room_id, therapist_id, starts_at, ends_at, reason), spa_rooms(id, name, kind, capacity, archived_at), spa_treatments(id, name, minutes, needs_therapist, room_kinds, archived_at), spa_opening_hours(weekday, opens, closes), spa_closures(on_date)",
    )
    .eq("organisation_id", ws.organisation.id)
    .eq("id", locationId)
    .lt("spa_blocks.starts_at", window.end)
    .gt("spa_blocks.ends_at", window.start)
    .gte("spa_closures.on_date", from)
    .lt("spa_closures.on_date", addDays(from, days))
    .maybeSingle()) as unknown as {
    data: {
      spa_blocks: DiaryBlock[];
      spa_rooms: (DiaryRoom & { archived_at: string | null })[];
      spa_treatments: {
        id: string;
        name: string;
        minutes: number;
        needs_therapist: boolean;
        room_kinds: string[];
        archived_at: string | null;
      }[];
      spa_opening_hours: (OpenHours & { weekday: number })[];
      spa_closures: { on_date: string }[];
    } | null;
    error: { code?: string; message?: string } | null;
  };
  if (error || !data) {
    partFailed("spa diary frame", error);
    return null;
  }
  const closed = new Set(data.spa_closures.map((c) => c.on_date));
  return {
    blocks: [...data.spa_blocks].sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
    rooms: data.spa_rooms
      .filter((r) => !r.archived_at)
      .map(({ id, name, kind, capacity }) => ({ id, name, kind, capacity }))
      .sort((a, b) => a.name.localeCompare(b.name, "en-GB") || a.id.localeCompare(b.id)),
    treatments: data.spa_treatments
      .map((tr) => ({
        id: tr.id,
        name: tr.name,
        minutes: tr.minutes,
        needsTherapist: tr.needs_therapist,
        roomKinds: tr.room_kinds,
        archived: tr.archived_at !== null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "en-GB") || a.id.localeCompare(b.id)),
    closedOn: (date) => closed.has(date),
    hoursOn: (date) => {
      if (!data.spa_opening_hours.length) return null;
      const weekday = ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
      return data.spa_opening_hours
        .filter((h) => h.weekday === weekday)
        .map((h) => ({ opens: h.opens.slice(0, 5), closes: h.closes.slice(0, 5) }))
        .sort((a, b) => a.opens.localeCompare(b.opens));
    },
  };
}

/**
 * One appointment with its history, consent record and the latest consent form. `"failed"` when it
 * could not be read, null when there is none. The consultation status is `"unknown"` when it or the
 * treatment could not be read: never "not needed", which would tell staff to skip the health check.
 * `failed` names the other reads that failed, so the page never shows them as empty or switched off.
 */
export async function loadAppointment(ws: Workspace, supabase: Supabase, id: string) {
  const org = ws.organisation.id;
  const { data: appt, error } = await supabase
    .from("spa_appointments")
    .select("*")
    .eq("organisation_id", org)
    .eq("id", id)
    .maybeSingle();
  if (error) return "failed" as const;
  if (!appt) return null;
  const a = appt as SpaAppointment;
  const [events, consents, consentForm, consultForm, status, treatment, room, settings] =
    await Promise.all([
      supabase
        .from("spa_appointment_events")
        .select("id, kind, from_value, to_value, actor_id, at")
        .eq("organisation_id", org)
        .eq("appointment_id", id)
        .order("at")
        .order("id"),
      supabase
        .from("spa_consents")
        .select("id, given, recorded_by, recorded_at, form_version_id")
        .eq("organisation_id", org)
        .eq("appointment_id", id)
        .order("recorded_at", { ascending: false })
        .order("id"),
      supabase
        .from("spa_consent_form_versions")
        .select("id, version, title, body")
        .eq("organisation_id", org)
        .eq("location_id", a.location_id)
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("spa_consult_form_versions")
        .select("id, version, questions")
        .eq("organisation_id", org)
        .eq("location_id", a.location_id)
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.rpc("spa_consult_status", { p_org: org, p_appointment: id }),
      a.treatment_id
        ? supabase
            .from("spa_treatments")
            .select("id, name, minutes, needs_consultation")
            .eq("id", a.treatment_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      a.room_id
        ? supabase.from("spa_rooms").select("id, name").eq("id", a.room_id).maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from("spa_settings")
        .select("consult_enabled, consult_idle_minutes")
        .eq("organisation_id", org)
        .eq("location_id", a.location_id)
        .maybeSingle(),
    ]);
  // The appointment names its treatment, so one that does not come back is a failed read too.
  const treatmentFailed = Boolean(a.treatment_id) && !treatment.data;
  const statusFailed = treatmentFailed || Boolean(status.error) || !status.data;
  const actorIds = [
    ...(events.data ?? []).map((e) => e.actor_id),
    ...(consents.data ?? []).map((c) => c.recorded_by),
  ];
  const [people, therapist] = await Promise.all([
    loadNames(supabase, actorIds),
    a.therapist_id
      ? therapistNameOf(ws, supabase, a.therapist_id)
      : Promise.resolve({ name: null, failed: false }),
  ]);
  return {
    appointment: a,
    events: events.data ?? [],
    consents: consents.data ?? [],
    consentForm: consentForm.data ?? null,
    questions: ((consultForm.data?.questions ?? []) as ConsultQuestion[]) ?? [],
    consultStatus: (statusFailed ? "unknown" : status.data) as
      "not_needed" | "not_started" | "entered" | "decided" | "unknown",
    treatment: treatment.data ?? null,
    treatmentFailed,
    failed: {
      consents: Boolean(consents.error),
      history: Boolean(events.error),
      settings: Boolean(settings.error),
      consentForm: Boolean(consentForm.error),
      questions: Boolean(consultForm.error),
      // As with the treatment: a room or therapist that is set but not returned was not read.
      room: Boolean(a.room_id) && !room.data,
      therapist: therapist.failed,
      names: people.failed,
    },
    room: room.data ?? null,
    therapistName: therapist.name,
    consultEnabled: Boolean(settings.data?.consult_enabled),
    idleMinutes: settings.data?.consult_idle_minutes ?? 10,
    names: people.names,
  };
}

async function therapistNameOf(ws: Workspace, supabase: Supabase, membershipId: string) {
  const { data } = await supabase
    .from("memberships")
    .select("user_id")
    .eq("organisation_id", ws.organisation.id)
    .eq("id", membershipId)
    .maybeSingle();
  if (!data) return { name: null, failed: true };
  const { names, failed } = await loadNames(supabase, [data.user_id]);
  return { name: failed ? null : (names.get(data.user_id) ?? "—"), failed };
}

/** The property's connected booking system, if any (status and last sync only). */
export async function loadBookingConnection(ws: Workspace, supabase: Supabase, locationId: string) {
  const { data } = await loaded(
    supabase
      .from("integration_connections")
      .select("id, provider, status, last_synced_at")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", locationId)
      .eq("kind", "spa_booking")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  return data ?? null;
}

export type SpaHours = T<"spa_opening_hours">;
export type SpaClosure = T<"spa_closures">;
export type SpaEquipment = T<"spa_equipment">;
export type SpaPackage = T<"spa_packages"> & { items: string[] };

/** Booking set-up at a property: opening hours, closures from today, equipment, treatment
 *  equipment links and packages with their treatments in order. */
export async function loadBookingSetup(
  ws: Workspace,
  supabase: Supabase,
  locationId: string,
  today: string,
) {
  const org = ws.organisation.id;
  const [hours, closures, equipment, links, packages, items] = await Promise.all([
    supabase
      .from("spa_opening_hours")
      .select("*")
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .order("weekday")
      .order("opens"),
    supabase
      .from("spa_closures")
      .select("*")
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .gte("on_date", today)
      .order("on_date")
      .limit(200),
    supabase
      .from("spa_equipment")
      .select("*")
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .order("name")
      .order("id"),
    supabase.from("spa_treatment_equipment").select("*").eq("organisation_id", org),
    supabase
      .from("spa_packages")
      .select("*")
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .order("name")
      .order("id"),
    supabase
      .from("spa_package_items")
      .select("*")
      .eq("organisation_id", org)
      .order("package_id")
      .order("sort"),
  ]);
  const byPackage = new Map<string, string[]>();
  for (const i of (items.data ?? []) as T<"spa_package_items">[]) {
    byPackage.set(i.package_id, [...(byPackage.get(i.package_id) ?? []), i.treatment_id]);
  }
  return {
    failed: Boolean(
      hours.error ||
      closures.error ||
      equipment.error ||
      links.error ||
      packages.error ||
      items.error,
    ),
    hours: (hours.data ?? []) as SpaHours[],
    closures: (closures.data ?? []) as SpaClosure[],
    equipment: (equipment.data ?? []) as SpaEquipment[],
    links: (links.data ?? []) as T<"spa_treatment_equipment">[],
    packages: ((packages.data ?? []) as T<"spa_packages">[]).map((p) => ({
      ...p,
      items: byPackage.get(p.id) ?? [],
    })) as SpaPackage[],
  };
}

// Bookings (spa booking Phase 1) ---------------------------------------------------------------

/** Guest contact columns: not readable directly; spa.book gets them through the contact functions. */
type ContactColumns = "guest_email" | "guest_phone" | "notes";
export type SpaBookingContact = Pick<T<"spa_bookings">, ContactColumns>;
export type SpaBooking = Omit<T<"spa_bookings">, ContactColumns | "cancel_token_hash">;
export type SpaVoucher = T<"spa_vouchers">;
export type SpaWaitlistEntry = Omit<T<"spa_waitlist">, ContactColumns>;
export type SpaWaitlistContact = Pick<T<"spa_waitlist">, "id" | ContactColumns>;

/** Every spa_bookings column signed-in users may select (no contact details, no cancel token). */
const BOOKING_COLUMNS =
  "id, organisation_id, location_id, department_id, ref, status, source, guest_name, guest_stay_ref, party_size, package_id, payment, total_pence, vat_pence, voucher_id, posted_to_room_at, created_by, created_at, updated_at, balance_method, confirmed_at, guest_cancelled_at";
/** Every spa_waitlist column signed-in users may select (no contact details). */
const WAITLIST_COLUMNS =
  "id, organisation_id, location_id, department_id, on_date, treatment_id, package_id, earliest, latest, guest_name, status, created_by, created_at, updated_at";

export type BookingLine = Pick<
  SpaAppointment,
  | "id"
  | "starts_at"
  | "ends_at"
  | "status"
  | "treatment_id"
  | "therapist_id"
  | "room_id"
  | "guest_label"
  | "price_pence"
  | "booking_id"
>;

/** Booking list columns: no email or phone (those show on the booking page only). */
const BOOKING_LIST_COLUMNS =
  "id, ref, status, source, guest_name, party_size, package_id, payment, total_pence, created_at, confirmed_at, guest_cancelled_at";
const LINE_COLUMNS =
  "id, starts_at, ends_at, status, treatment_id, therapist_id, room_id, guest_label, price_pence, booking_id";

export type BookingListItem = Pick<
  SpaBooking,
  | "id"
  | "ref"
  | "status"
  | "source"
  | "guest_name"
  | "party_size"
  | "package_id"
  | "payment"
  | "total_pence"
  | "created_at"
  | "confirmed_at"
  | "guest_cancelled_at"
> & { lines: BookingLine[] };

/**
 * Bookings with an appointment on one London day at a property, earliest first, with their
 * lines that day. `failed` is set when any read failed, so the page never says "no bookings"
 * for a load error.
 */
export async function loadBookingsForDay(
  ws: Workspace,
  supabase: Supabase,
  locationId: string,
  day: string,
  filter: { status?: BookingWord; source?: string },
) {
  const window = londonWindow(day, 1);
  const lines = await fetchAll<BookingLine>(
    (from, to) =>
      supabase
        .from("spa_appointments")
        .select(LINE_COLUMNS)
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", locationId)
        .gte("starts_at", window.start)
        .lt("starts_at", window.end)
        .order("starts_at")
        .order("id")
        .range(from, to) as unknown as PromiseLike<{ data: BookingLine[] | null; error: null }>,
  );
  const ids = [...new Set((lines.data ?? []).map((l) => l.booking_id).filter(Boolean))];
  let bookings: BookingListItem[] = [];
  let failed = Boolean(lines.error);
  for (let i = 0; i < ids.length && !failed; i += 200) {
    let q = supabase
      .from("spa_bookings")
      .select(BOOKING_LIST_COLUMNS)
      .eq("organisation_id", ws.organisation.id)
      .in("id", ids.slice(i, i + 200));
    if (filter.status) {
      const { status, confirmed } = wordFilter(filter.status);
      q = q.eq("status", status);
      if (confirmed === true) q = q.not("confirmed_at", "is", null);
      if (confirmed === false) q = q.is("confirmed_at", null);
    }
    if (filter.source) q = q.eq("source", filter.source as SpaBooking["source"]);
    const { data, error } = await q;
    if (error) failed = true;
    bookings = bookings.concat(
      ((data ?? []) as Omit<BookingListItem, "lines">[]).map((b) => ({ ...b, lines: [] })),
    );
  }
  const byId = new Map(bookings.map((b) => [b.id, b]));
  for (const l of lines.data ?? []) byId.get(l.booking_id)?.lines.push(l);
  bookings.sort(
    (a, b) =>
      (a.lines[0]?.starts_at ?? "").localeCompare(b.lines[0]?.starts_at ?? "") ||
      a.ref.localeCompare(b.ref),
  );
  return { failed, bookings };
}

/** How many online requests the bookings page lists at once. */
export const REQUESTS_SHOWN = 50;

/** Bookings waiting for the spa's answer at a property, whatever their day, soonest first. */
export async function loadRequests(ws: Workspace, supabase: Supabase, locationId: string) {
  const now = Date.now();
  const { data, error } = await supabase
    .from("spa_bookings")
    .select(`${BOOKING_LIST_COLUMNS}, lines:spa_appointments(${LINE_COLUMNS})`)
    .eq("organisation_id", ws.organisation.id)
    .eq("location_id", locationId)
    .eq("status", "requested")
    .order("created_at")
    .order("id")
    .limit(200);
  const first = (b: BookingListItem) => b.lines[0]?.starts_at ?? "";
  const bookings = ((data ?? []) as unknown as BookingListItem[])
    .map((b) => ({
      ...b,
      lines: [...b.lines].sort((x, y) => x.starts_at.localeCompare(y.starts_at)),
    }))
    // a request whose time has passed needs no answer; the Action Centre drops it too
    .filter((b) => b.lines.some((l) => Date.parse(l.starts_at) > now))
    .sort((a, b) => first(a).localeCompare(first(b)) || a.ref.localeCompare(b.ref));
  return { failed: Boolean(error), bookings };
}

/**
 * One booking by its reference, with all its lines, its package and its voucher. The guest's
 * email, phone and notes come only when `withContact` (spa.book) is set, through
 * `spa_booking_contact`, which checks spa.book where the booking is.
 */
export async function loadBooking(
  ws: Workspace,
  supabase: Supabase,
  ref: string,
  withContact: boolean,
) {
  const org = ws.organisation.id;
  const { data: b, error } = await supabase
    .from("spa_bookings")
    .select(BOOKING_COLUMNS)
    .eq("organisation_id", org)
    .eq("ref", ref)
    .maybeSingle();
  if (error) return "failed" as const;
  if (!b) return null;
  const booking = b as unknown as SpaBooking;
  const [lines, pkg, voucher, redemptions, contact] = await Promise.all([
    supabase
      .from("spa_appointments")
      .select(LINE_COLUMNS)
      .eq("organisation_id", org)
      .eq("booking_id", booking.id)
      .order("starts_at")
      .order("id"),
    booking.package_id
      ? supabase.from("spa_packages").select("id, name").eq("id", booking.package_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    booking.voucher_id
      ? supabase
          .from("spa_vouchers")
          .select("id, code, kind, balance_pence, expires_on, status")
          .eq("id", booking.voucher_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("spa_voucher_redemptions")
      .select("id, amount_pence, reason, created_at")
      .eq("organisation_id", org)
      .eq("booking_id", booking.id)
      .order("created_at")
      .order("id"),
    withContact
      ? supabase.rpc("spa_booking_contact", { p_org: org, p_booking: booking.id })
      : Promise.resolve({ data: null, error: null }),
  ]);
  // spa.book in another department: the contact call is refused (42501); show none, not an error.
  const guestContact = contactOutcome(
    contact as { data: unknown; error: { code?: string } | null },
  );
  return {
    failed: Boolean(
      lines.error || pkg.error || voucher.error || redemptions.error || guestContact.failed,
    ),
    booking,
    contact: guestContact.contact as SpaBookingContact | null,
    lines: (lines.data ?? []) as BookingLine[],
    packageName: (pkg.data as { name: string } | null)?.name ?? null,
    voucher: voucher.data as Pick<
      SpaVoucher,
      "id" | "code" | "kind" | "balance_pence" | "expires_on" | "status"
    > | null,
    redemptions: (redemptions.data ?? []) as Pick<
      T<"spa_voucher_redemptions">,
      "id" | "amount_pence" | "reason" | "created_at"
    >[],
  };
}

/**
 * An appointment's booking: its reference and whether it is confirmed (for the appointment page).
 * `failed` when it could not be read, so the page never says "Booked" for a confirmed booking.
 */
export async function loadBookingOf(ws: Workspace, supabase: Supabase, bookingId: string | null) {
  if (!bookingId) return { failed: false, booking: null };
  const { data, error } = await supabase
    .from("spa_bookings")
    .select("id, ref, status, confirmed_at")
    .eq("organisation_id", ws.organisation.id)
    .eq("id", bookingId)
    .maybeSingle();
  return {
    failed: Boolean(error),
    booking: (data ?? null) as Pick<SpaBooking, "id" | "ref" | "status" | "confirmed_at"> | null,
  };
}

/**
 * Waitlist entries at a property from a day on (open and offered first), up to 200. Contact
 * details (email, phone, notes) come only when `withContact` (spa.book) is set, through
 * `spa_waitlist_contact`, keyed by entry id.
 */
export async function loadWaitlist(
  ws: Workspace,
  supabase: Supabase,
  locationId: string,
  from: string,
  includeClosed: boolean,
  withContact: boolean,
) {
  let q = supabase
    .from("spa_waitlist")
    .select(WAITLIST_COLUMNS)
    .eq("organisation_id", ws.organisation.id)
    .eq("location_id", locationId)
    .gte("on_date", from);
  if (!includeClosed) q = q.in("status", ["open", "offered"]);
  const { data, error } = await q.order("on_date").order("earliest").order("id").limit(200);
  const entries = (data ?? []) as unknown as SpaWaitlistEntry[];
  const contacts = new Map<string, SpaWaitlistContact>();
  let contactFailed = false;
  if (withContact && entries.length) {
    const res = await supabase.rpc("spa_waitlist_contact", {
      p_org: ws.organisation.id,
      p_ids: entries.map((e) => e.id),
    });
    contactFailed = Boolean(res.error);
    for (const c of (res.data ?? []) as SpaWaitlistContact[]) contacts.set(c.id, c);
  }
  return { failed: Boolean(error) || contactFailed, entries, contacts };
}

/** Vouchers for this property and for all properties, newest first, up to 200. */
export async function loadVouchers(ws: Workspace, supabase: Supabase, locationId: string) {
  const { data, error } = await supabase
    .from("spa_vouchers")
    .select("*")
    .eq("organisation_id", ws.organisation.id)
    .or(`location_id.eq.${locationId},location_id.is.null`)
    .order("issued_at", { ascending: false })
    .order("id")
    .limit(200);
  return { failed: Boolean(error), vouchers: (data ?? []) as SpaVoucher[] };
}

/** Vouchers with value left and no recorded price, of every property the reader sees: the first 200, and how many there are. */
export async function loadUnpriced(ws: Workspace, supabase: Supabase) {
  const { data, count, error } = await supabase
    .from("spa_vouchers")
    .select("*", { count: "exact" })
    .eq("organisation_id", ws.organisation.id)
    .is("paid_pence", null)
    .eq("status", "active")
    .order("issued_at", { ascending: false })
    .order("id")
    .limit(200);
  return { failed: Boolean(error), vouchers: (data ?? []) as SpaVoucher[], count: count ?? 0 };
}

/** Packages at a property with their treatments in order (for the booking panel). */
export async function loadPackages(ws: Workspace, supabase: Supabase, locationId: string) {
  const org = ws.organisation.id;
  const [packages, items] = await Promise.all([
    supabase
      .from("spa_packages")
      .select("*")
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .is("archived_at", null)
      .order("name")
      .order("id"),
    supabase
      .from("spa_package_items")
      .select("*")
      .eq("organisation_id", org)
      .order("package_id")
      .order("sort"),
  ]);
  const byPackage = new Map<string, string[]>();
  for (const i of (items.data ?? []) as T<"spa_package_items">[]) {
    byPackage.set(i.package_id, [...(byPackage.get(i.package_id) ?? []), i.treatment_id]);
  }
  return {
    failed: Boolean(packages.error || items.error),
    packages: ((packages.data ?? []) as T<"spa_packages">[]).map((p) => ({
      ...p,
      items: byPackage.get(p.id) ?? [],
    })) as SpaPackage[],
  };
}
