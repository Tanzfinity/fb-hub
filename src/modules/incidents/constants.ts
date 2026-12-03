export const INCIDENT_KINDS = [
  "maintenance",
  "accident",
  "guest",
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
