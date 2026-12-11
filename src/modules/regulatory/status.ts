export const PLATFORM_STATUSES = [
  "detected",
  "retrieved",
  "analysed",
  "awaiting_verification",
  "verified",
  "not_relevant",
  "superseded",
  "withdrawn",
] as const;
export type PlatformStatus = (typeof PLATFORM_STATUSES)[number];

export type BusinessStatus =
  "impact_assessment_required" | "action_required" | "implemented" | "not_applicable";

export type Badge = "new" | "updated" | "under_review" | "verified";

/** New and Updated last 14 days; the dashboard cards show the last 90 days. */
export const BADGE_DAYS = 14;
export const CARD_DAYS = 90;
export const CARD_ITEMS = 3;

const DAY = 86_400_000;

/** Not yet confirmed by Taventra: always shown with "Not yet verified by Taventra". */
export function isUnverified(status: PlatformStatus): boolean {
  return (
    status === "detected" ||
    status === "retrieved" ||
    status === "analysed" ||
    status === "awaiting_verification" ||
    status === "not_relevant"
  );
}

/** The card badge for an item (derived, never stored). */
export function badgeFor(
  item: {
    status: PlatformStatus;
    firstSeenAt: string;
    latestVersionAt: string;
    versionCount: number;
  },
  now: Date,
): Badge | null {
  if (item.status === "awaiting_verification") return "under_review";
  if (item.status === "not_relevant") return null;
  const recent = (iso: string) => now.getTime() - new Date(iso).getTime() < BADGE_DAYS * DAY;
  if (item.versionCount <= 1 && recent(item.firstSeenAt)) return "new";
  if (item.versionCount > 1 && recent(item.latestVersionAt)) return "updated";
  if (item.status === "verified") return "verified";
  return null;
}
