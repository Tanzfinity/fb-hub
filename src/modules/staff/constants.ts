export const EMPLOYMENT_TYPES = [
  "full_time",
  "part_time",
  "casual",
  "agency",
  "apprentice",
] as const;

export const SKILL_LEVELS = ["learning", "competent", "trainer"] as const;

/** Keys into staff.onboarding.suggested — common UK hospitality starter steps. */
export const SUGGESTED_ONBOARDING_STEPS = [
  "contract",
  "rightToWork",
  "uniform",
  "siteTour",
  "fireSafety",
  "foodHygiene",
  "allergens",
  "procedures",
  "clockPin",
] as const;
