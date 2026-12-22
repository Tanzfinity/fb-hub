export const INCIDENT_KINDS = [
  "maintenance",
  "accident",
  "guest",
  "guest_request",
  "stock",
  "food_safety",
  "security",
  "other",
] as const;
export type IncidentKind = (typeof INCIDENT_KINDS)[number];

/** Food safety issues need one of these (Phase 5b). */
export const FOOD_CATEGORIES = [
  "complaint",
  "suspected_illness",
  "pest",
  "foreign_body",
  "other",
] as const;
export type FoodCategory = (typeof FOOD_CATEGORIES)[number];

/** Guest complaint and recovery log (21/12/2026): what a recovery record can hold. */
export const GUEST_AREAS = ["restaurant", "bar", "rooms", "spa", "events", "other"] as const;
export type GuestArea = (typeof GUEST_AREAS)[number];
export const GUEST_CAUSES = [
  "food_quality",
  "wait_time",
  "staff",
  "cleanliness",
  "noise",
  "booking",
  "price",
  "other",
] as const;
export type GuestCause = (typeof GUEST_CAUSES)[number];
export const GUEST_RECOVERIES = [
  "apology",
  "replacement",
  "discount",
  "free_item",
  "refund",
  "room_move",
  "other",
] as const;
export type GuestRecovery = (typeof GUEST_RECOVERIES)[number];
export const GUEST_OUTCOMES = ["happy", "not_happy", "unknown"] as const;
export type GuestOutcome = (typeof GUEST_OUTCOMES)[number];
/** £5,000: the most one recovery can cost (the database refuses more). */
export const MAX_RECOVERY_PENCE = 500000;

/** Issues that take a recovery: guest complaints and requests, and food complaints. */
export function takesRecovery(kind: string, foodCategory: string | null) {
  return (
    kind === "guest" ||
    kind === "guest_request" ||
    (kind === "food_safety" && foodCategory === "complaint")
  );
}

export const INCIDENT_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export const INCIDENT_STATUSES = ["open", "in_progress", "resolved"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const SEVERITY_TONE = {
  low: "neutral",
  medium: "info",
  high: "warning",
  critical: "danger",
} as const;

export const STATUS_TONE = { open: "warning", in_progress: "info", resolved: "success" } as const;

/** Photos live in the reporter's own folder: {organisation_id}/{user_id}/{uuid}.jpg */
export function isOwnPhotoPath(path: string, organisationId: string, userId: string) {
  const prefix = `${organisationId}/${userId}/`;
  return path.startsWith(prefix) && /^[0-9a-f-]{36}\.jpg$/.test(path.slice(prefix.length));
}
