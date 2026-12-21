import "server-only";
import type { Supabase } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import { addDays, londonLocalToIso } from "@/core/time";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Database } from "@/lib/supabase/database.types";
import type { DiaryAppointment } from "./diary";
import type { ConsultQuestion } from "./schemas";

type T<N extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][N]["Row"];
export type SpaRoom = T<"spa_rooms">;
export type SpaTreatment = T<"spa_treatments">;
export type SpaSettings = T<"spa_settings">;
export type SpaAppointment = T<"spa_appointments">;
export type Person = { id: string; name: string };

/** Display names for user ids (RLS: people in the caller's organisations). */
async function loadNames(supabase: Supabase, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map<string, string>();
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, preferred_name, email")
    .in("id", unique);
  return new Map(
    (data ?? []).map((p) => [p.id, p.preferred_name || p.full_name || p.email || "—"]),
  );
}

const APPT_COLUMNS =
  "id, starts_at, ends_at, status, source, clash, therapist_id, room_id, treatment_id, unmapped_code, guest_name";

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
  const ids = [...new Set((links.data ?? []).map((l) => l.membership_id))];
  const members = ids.length
    ? await supabase
        .from("memberships")
        .select("id, user_id")
        .eq("organisation_id", ws.organisation.id)
        .in("id", ids)
    : { data: [] as { id: string; user_id: string }[], error: null };
  const names = await loadNames(
    supabase,
    (members.data ?? []).map((m) => m.user_id),
  );
  const therapists: Person[] = (members.data ?? [])
    .map((m) => ({ id: m.id, name: names.get(m.user_id) ?? "—" }))
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  return {
    failed: Boolean(links.error || members.error),
    therapists,
    links: links.data ?? [],
  };
}

/** Everyone in the business who could be a therapist (for linking treatments in set-up). */
export async function loadMembers(ws: Workspace, supabase: Supabase): Promise<Person[]> {
  const { data } = await fetchAll<{ id: string; user_id: string }>((from, to) =>
    supabase
      .from("memberships")
      .select("id, user_id")
      .eq("organisation_id", ws.organisation.id)
      .is("deleted_at", null)
      .order("id")
      .range(from, to),
  );
  const names = await loadNames(
    supabase,
    (data ?? []).map((m) => m.user_id),
  );
  return (data ?? [])
    .map((m) => ({ id: m.id, name: names.get(m.user_id) ?? "—" }))
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
}

/** Appointments at a property between two instants (RLS limits them to the person's departments). */
export async function loadAppointments(
  ws: Workspace,
  supabase: Supabase,
  locationId: string,
  window: { start: string; end: string },
  therapistId?: string,
) {
  return fetchAll<DiaryAppointment>((from, to) => {
    let q = supabase
      .from("spa_appointments")
      .select(APPT_COLUMNS)
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", locationId)
      .gte("starts_at", window.start)
      .lt("starts_at", window.end);
    if (therapistId) q = q.eq("therapist_id", therapistId);
    return q.order("starts_at").order("id").range(from, to) as unknown as PromiseLike<{
      data: DiaryAppointment[] | null;
      error: null;
    }>;
  });
}

/** One appointment with its history, consent record and the latest consent form. */
export async function loadAppointment(ws: Workspace, supabase: Supabase, id: string) {
  const org = ws.organisation.id;
  const { data: appt } = await supabase
    .from("spa_appointments")
    .select("*")
    .eq("organisation_id", org)
    .eq("id", id)
    .maybeSingle();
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
  const actorIds = [
    ...(events.data ?? []).map((e) => e.actor_id),
    ...(consents.data ?? []).map((c) => c.recorded_by),
  ];
  const [names, therapistName] = await Promise.all([
    loadNames(supabase, actorIds),
    a.therapist_id ? therapistNameOf(ws, supabase, a.therapist_id) : Promise.resolve(null),
  ]);
  return {
    appointment: a,
    events: events.data ?? [],
    consents: consents.data ?? [],
    consentForm: consentForm.data ?? null,
    questions: ((consultForm.data?.questions ?? []) as ConsultQuestion[]) ?? [],
    consultStatus: (status.data ?? "not_needed") as
      "not_needed" | "not_started" | "entered" | "decided",
    treatment: treatment.data ?? null,
    room: room.data ?? null,
    therapistName,
    consultEnabled: Boolean(settings.data?.consult_enabled),
    idleMinutes: settings.data?.consult_idle_minutes ?? 10,
    names,
  };
}

async function therapistNameOf(ws: Workspace, supabase: Supabase, membershipId: string) {
  const { data } = await supabase
    .from("memberships")
    .select("user_id")
    .eq("organisation_id", ws.organisation.id)
    .eq("id", membershipId)
    .maybeSingle();
  if (!data) return null;
  const names = await loadNames(supabase, [data.user_id]);
  return names.get(data.user_id) ?? null;
}

/** The property's connected booking system, if any (status and last sync only). */
export async function loadBookingConnection(ws: Workspace, supabase: Supabase, locationId: string) {
  const { data } = await supabase
    .from("integration_connections")
    .select("id, provider, status, last_synced_at")
    .eq("organisation_id", ws.organisation.id)
    .eq("location_id", locationId)
    .eq("kind", "spa_booking")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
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
