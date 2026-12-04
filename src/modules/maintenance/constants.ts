export const JOB_KINDS = ["fault", "service"] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export const JOB_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type JobPriority = (typeof JOB_PRIORITIES)[number];

export const JOB_STATUSES = ["reported", "assigned", "waiting", "fixed", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Jobs still to be done. */
export const OPEN_STATUSES = ["reported", "assigned", "waiting"] as const;

export const ASSET_CATEGORIES = [
  "kitchen",
  "refrigeration",
  "bar",
  "cellar",
  "laundry",
  "hvac",
  "plumbing",
  "electrical",
  "building",
  "it",
  "other",
] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const PRIORITY_TONE = {
  low: "neutral",
  normal: "info",
  high: "warning",
  urgent: "danger",
} as const;

export const STATUS_TONE = {
  reported: "warning",
  assigned: "info",
  waiting: "neutral",
  fixed: "success",
  cancelled: "neutral",
} as const;

export const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export function isOpen(status: string) {
  return (OPEN_STATUSES as readonly string[]).includes(status);
}

/** Statuses the person assigned (not a manager) may choose. */
export function assigneeStatuses(current: string): JobStatus[] {
  return isOpen(current) ? ["assigned", "waiting", "fixed"] : [];
}

/** Photos live in the reporter's own folder: {organisation_id}/{user_id}/{uuid}.jpg */
export function isOwnPhotoPath(path: string, organisationId: string, userId: string) {
  const prefix = `${organisationId}/${userId}/`;
  return path.startsWith(prefix) && /^[0-9a-f-]{36}\.jpg$/.test(path.slice(prefix.length));
}
