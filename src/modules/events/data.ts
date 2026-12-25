import "server-only";
import type { Supabase } from "@/core/server-action";
import type { EventStatus, EventType, Layout, SheetLine, SheetSection } from "./constants";
import type { EventField } from "./fields";

export const EVENT_COLUMNS =
  "id, location_id, space_id, title, event_type, status, starts_at, ends_at, guests, final_guests, final_numbers_due, hold_until, layout, team_notes, coordinator_id, sheet_version, sheet_issued_at, sheet_changed_at, confirmed_at, completed_at, cancelled_at, cancelled_reason, created_at";

export type EventRow = {
  id: string;
  location_id: string;
  space_id: string | null;
  title: string;
  event_type: EventType;
  status: EventStatus;
  starts_at: string;
  ends_at: string;
  guests: number;
  final_guests: number | null;
  final_numbers_due: string | null;
  /** Provisional bookings: the day a manager must confirm or release it by. */
  hold_until: string | null;
  layout: Layout | null;
  team_notes: string | null;
  coordinator_id: string | null;
  sheet_version: number;
  sheet_issued_at: string | null;
  sheet_changed_at: string | null;
  confirmed_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancelled_reason: string | null;
  created_at: string;
};

export type Space = {
  id: string;
  location_id: string;
  name: string;
  capacity_seated: number | null;
  capacity_standing: number | null;
  notes: string | null;
  archived_at: string | null;
};

/** Rooms in an organisation (optionally one property), active first then by name. */
export async function loadSpaces(
  supabase: Supabase,
  organisationId: string,
  locationId: string | null,
): Promise<{ spaces: Space[]; failed: boolean }> {
  let q = supabase
    .from("ev_spaces")
    .select("id, location_id, name, capacity_seated, capacity_standing, notes, archived_at")
    .eq("organisation_id", organisationId)
    .order("name")
    .order("id");
  if (locationId) q = q.eq("location_id", locationId);
  const { data, error } = await q;
  return { spaces: (data ?? []) as Space[], failed: Boolean(error) };
}

/** Extra booking fields, active first by position then archived (RLS limits who may read). */
export async function loadFields(
  supabase: Supabase,
  organisationId: string,
): Promise<{ fields: EventField[]; failed: boolean }> {
  const { data, error } = await supabase
    .from("ev_fields")
    .select("id, name, position, archived_at")
    .eq("organisation_id", organisationId)
    .order("position")
    .order("id");
  return { fields: (data ?? []) as EventField[], failed: Boolean(error) };
}

/**
 * Current answers for one event, keyed by field id. `failed` tells a failed read apart from a
 * booking with no answers, so a form never shows empty boxes for answers it could not load.
 */
export async function loadAnswers(
  supabase: Supabase,
  organisationId: string,
  eventId: string,
): Promise<{ answers: Record<string, string>; failed: boolean }> {
  const { data, error } = await supabase
    .from("ev_event_field_values")
    .select("field_id, value")
    .eq("organisation_id", organisationId)
    .eq("event_id", eventId);
  if (error) return { answers: {}, failed: true };
  return {
    answers: Object.fromEntries((data ?? []).map((r) => [r.field_id, r.value])),
    failed: false,
  };
}

export type TemplateChoice = {
  id: string;
  name: string;
  event_type: EventType | null;
  line_count: number;
};

/** Active templates to pick from when creating or filling a booking (no prices). */
export async function loadTemplateChoices(
  supabase: Supabase,
  organisationId: string,
): Promise<{ choices: TemplateChoice[]; failed: boolean }> {
  const { data, error } = await supabase.rpc("ev_template_choices", {
    p_organisation_id: organisationId,
  });
  return { choices: (data ?? []) as TemplateChoice[], failed: Boolean(error) };
}

/** Working sheet lines for the editor. Prices come back only for events managers. */
export async function loadEditorLines(
  supabase: Supabase,
  organisationId: string,
  eventId: string,
): Promise<{ lines: SheetLine[]; failed: boolean }> {
  const { data, error } = await supabase.rpc("ev_sheet_lines_for_editor", {
    p_organisation_id: organisationId,
    p_event_id: eventId,
  });
  const lines = (data ?? []).map((l): SheetLine => ({
    id: l.id,
    section: l.section as SheetSection,
    at_time: l.at_time,
    description: l.description,
    quantity: l.quantity,
    unit_price_pence: l.unit_price_pence,
    notes: l.notes,
    priced: l.priced,
  }));
  return { lines, failed: Boolean(error) };
}

export type TemplateRow = {
  id: string;
  name: string;
  event_type: EventType | null;
  field_values: Record<string, string>;
  lines: SheetLine[];
  archived_at: string | null;
  updated_at: string;
};

/** All templates with their lines and prices: events managers only (RLS). */
export async function loadTemplates(
  supabase: Supabase,
  organisationId: string,
): Promise<{ templates: TemplateRow[]; failed: boolean }> {
  const { data, error } = await supabase
    .from("ev_sheet_templates")
    .select("id, name, event_type, field_values, lines, archived_at, updated_at")
    .eq("organisation_id", organisationId)
    .order("name")
    .order("id");
  return { templates: (data ?? []) as unknown as TemplateRow[], failed: Boolean(error) };
}

/** The departments and people chosen to read an event's issued sheet (writers and managers only). */
export async function loadReaders(
  supabase: Supabase,
  organisationId: string,
  eventId: string,
): Promise<{ departmentIds: string[]; userIds: string[]; failed: boolean }> {
  const { data, error } = await supabase
    .from("ev_sheet_readers")
    .select("department_id, user_id")
    .eq("organisation_id", organisationId)
    .eq("event_id", eventId)
    .limit(200);
  const rows = data ?? [];
  return {
    departmentIds: rows.flatMap((r) => (r.department_id ? [r.department_id] : [])),
    userIds: rows.flatMap((r) => (r.user_id ? [r.user_id] : [])),
    failed: Boolean(error),
  };
}

export type ReaderOptions = {
  departments: { id: string; name: string; events_open: boolean }[];
  /** events_open is false when the person's own department limits close Events to them. */
  people: {
    id: string;
    name: string;
    departments: string[];
    department_ids: string[];
    events_open: boolean;
  }[];
};

/** Departments and people that can be chosen as readers of this event's sheet. */
export async function loadReaderOptions(
  supabase: Supabase,
  organisationId: string,
  eventId: string,
): Promise<{ options: ReaderOptions; failed: boolean }> {
  const { data, error } = await supabase.rpc("ev_reader_options", {
    p_organisation_id: organisationId,
    p_event_id: eventId,
  });
  const o = (data ?? {}) as Partial<ReaderOptions>;
  return {
    options: { departments: o.departments ?? [], people: o.people ?? [] },
    failed: Boolean(error),
  };
}

export type MenuRow = {
  id: string;
  version: number;
  file_name: string;
  size_bytes: number;
  uploaded_by: string | null;
  uploaded_at: string;
  withdrawn_at: string | null;
};

/** Menu versions of one event, newest first. RLS decides which (withdrawn ones: managers, sheet and menu holders). */
export async function loadMenus(
  supabase: Supabase,
  organisationId: string,
  eventId: string,
): Promise<{ menus: MenuRow[]; failed: boolean }> {
  const { data, error } = await supabase
    .from("ev_menus")
    .select("id, version, file_name, size_bytes, uploaded_by, uploaded_at, withdrawn_at")
    .eq("organisation_id", organisationId)
    .eq("event_id", eventId)
    .order("version", { ascending: false })
    .limit(20);
  return { menus: (data ?? []) as MenuRow[], failed: Boolean(error) };
}
