/**
 * Business event spine (public.business_events). Events are written only by database
 * triggers (migration 20261209100200); the app reads them under RLS. Payloads hold
 * identifiers, codes, times and counts only — never names, notes or health details.
 */

export const BUSINESS_EVENT_KINDS = [
  "checklist.completed",
  "temperature.out_of_range",
  "incident.reported",
  "task.completed",
  "shift.published",
  "shift.unpublished",
  "leave.approved",
  "leave.cancelled",
] as const;

export type BusinessEventKind = (typeof BUSINESS_EVENT_KINDS)[number];

export type EventSensitivity = "operational" | "personal" | "restricted";

/** Payload fields copied by each trigger (dates and times are ISO strings). */
export type BusinessEventPayloads = {
  "checklist.completed": {
    template_id: string;
    run_date: string;
    is_scheduled: boolean;
    out_of_range: number;
  };
  "temperature.out_of_range": {
    equipment_id: string;
    reading_c: number;
    min_c: number | null;
    max_c: number | null;
    corrective_action_id: string | null;
  };
  "incident.reported": { kind: string; severity: string; food_category: string | null };
  "task.completed": {
    priority: string;
    source_type: string;
    due_at: string | null;
    on_time: boolean | null;
  };
  "shift.published": {
    starts_at: string;
    ends_at: string;
    break_minutes: number;
    open: boolean;
    is_training: boolean;
  };
  /** A published shift taken back to draft or deleted (deleted = true). */
  "shift.unpublished": { starts_at: string; ends_at: string; deleted: boolean };
  "leave.approved": { starts_on: string; ends_on: string; days: number; part_day: boolean };
  /** Approved leave later cancelled or otherwise moved off approved. */
  "leave.cancelled": { starts_on: string; ends_on: string };
};

type EventBase = {
  id: string;
  organisationId: string;
  locationId: string | null;
  departmentId: string | null;
  occurredAt: string;
  entityType: string;
  entityId: string | null;
  actorMembershipId: string | null;
  subjectMembershipId: string | null;
  sensitivity: EventSensitivity;
};

/** A known event, narrowed by kind so its payload is typed. */
export type BusinessEvent = {
  [K in BusinessEventKind]: EventBase & { kind: K; payload: BusinessEventPayloads[K] };
}[BusinessEventKind];

export function isBusinessEventKind(kind: string): kind is BusinessEventKind {
  return (BUSINESS_EVENT_KINDS as readonly string[]).includes(kind);
}

/** Row shape as PostgREST returns it. */
export type BusinessEventRow = {
  id: string;
  organisation_id: string;
  location_id: string | null;
  department_id: string | null;
  occurred_at: string;
  kind: string;
  entity_type: string;
  entity_id: string | null;
  actor_membership_id: string | null;
  subject_membership_id: string | null;
  sensitivity: EventSensitivity;
  payload: unknown;
};

/**
 * Maps a row to a typed event, or null for kinds this build does not know (newer
 * migrations may add kinds before the app learns them) or a payload that is not an object.
 */
export function toBusinessEvent(row: BusinessEventRow): BusinessEvent | null {
  if (!isBusinessEventKind(row.kind)) return null;
  if (typeof row.payload !== "object" || row.payload === null || Array.isArray(row.payload)) {
    return null;
  }
  return {
    id: row.id,
    organisationId: row.organisation_id,
    locationId: row.location_id,
    departmentId: row.department_id,
    occurredAt: row.occurred_at,
    kind: row.kind,
    entityType: row.entity_type,
    entityId: row.entity_id,
    actorMembershipId: row.actor_membership_id,
    subjectMembershipId: row.subject_membership_id,
    sensitivity: row.sensitivity,
    payload: row.payload,
  } as BusinessEvent;
}
