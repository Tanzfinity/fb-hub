/**
 * Food safety records (Phase 5b). Limits are the business's own: these are only
 * suggestions when adding equipment, with their sources:
 *  - fridge 5°C or below: "Set your fridge to 5°C or below" (gov.uk, Food hygiene
 *    for businesses: Chilling and freezing) [V]
 *  - display 8°C or below: "Chilled food must be kept at 8°C or below. This is a legal
 *    requirement in England, Wales and Northern Ireland. It's recommended in Scotland." (same page) [V]
 *  - hot holding 63°C or above: "Hot food must be kept at or above 63°C" (gov.uk, Cooking) [V].
 *    Scotland: food must be kept "at a temperature above 63°C" (Food Hygiene (Scotland)
 *    Regulations 2006, sch. 4 para. 2) and FSS CookSafe says "above 63°C" [V]; the hint says so.
 *  - freezer -18°C or below: "Freezing of food at temperatures of -18°C or below will
 *    prevent bacteria multiplying" (FSS CookSafe House Rules: Temperature control) [V]
 */
export const EQUIPMENT_KINDS = ["fridge", "freezer", "hot_hold", "display", "other"] as const;
export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number];

export const SUGGESTED_LIMITS: Record<EquipmentKind, { min: number | null; max: number | null }> = {
  fridge: { min: null, max: 5 },
  freezer: { min: null, max: -18 },
  hot_hold: { min: 63, max: null },
  display: { min: null, max: 8 },
  other: { min: null, max: null },
};

export const CLEANING_FREQUENCIES = ["daily", "weekly", "monthly"] as const;
export type CleaningFrequency = (typeof CLEANING_FREQUENCIES)[number];

export const DELIVERY_OUTCOMES = ["accepted", "accepted_with_issue", "rejected"] as const;
export type DeliveryOutcome = (typeof DELIVERY_OUTCOMES)[number];

/** Accepted without an issue although the chilled food was above 8°C (source above). */
export const deliveryTooWarm = (outcome: DeliveryOutcome, chilled: number | null) =>
  outcome === "accepted" && chilled !== null && chilled > SUGGESTED_LIMITS.display.max!;

export const CLEANING_STATUS_TONE = {
  done: "success",
  late: "warning",
  due: "info",
  missed: "danger",
} as const;

/** Longest date range for the inspection records page. */
export const MAX_RECORD_DAYS = 92;

/**
 * Retention periods an owner can choose (months). No fixed legal period for these
 * records was found on the FSA pages; the business decides [A]. The database
 * accepts 12 to 120 months.
 */
export const RETENTION_CHOICES = [12, 24, 36, 60, 84, 120] as const;
