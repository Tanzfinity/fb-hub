import type { NavGroupKey } from "@/components/app-shell/nav-model";

/** The 11 Regulatory Intelligence areas, in the order the dashboard shows them. */
export const REG_CATEGORIES = [
  "food_safety",
  "health_safety",
  "fire_safety",
  "employment",
  "licensing",
  "environment",
  "data_protection",
  "accessibility",
  "consumer",
  "industry_guidance",
  "other",
] as const;
export type RegCategory = (typeof REG_CATEGORIES)[number];

export function isRegCategory(value: string): value is RegCategory {
  return (REG_CATEGORIES as readonly string[]).includes(value);
}

/** The app areas where a category's updates belong by default (a business can change it per item). */
export const categoryAreas: Record<RegCategory, readonly NavGroupKey[]> = {
  food_safety: ["fnb", "safety"],
  health_safety: ["safety", "operations"],
  fire_safety: ["safety", "maintenance"],
  employment: ["people"],
  licensing: ["fnb", "operations"],
  environment: ["operations", "maintenance"],
  data_protection: ["people", "operations"],
  accessibility: ["rooms", "operations"],
  consumer: ["fnb", "finance"],
  industry_guidance: ["operations"],
  other: ["operations"],
};

export const DOC_TYPES = ["legislation", "guidance", "standard", "announcement"] as const;
export type DocType = (typeof DOC_TYPES)[number];

/** The app areas an item can be routed to (the areas with a dashboard). */
export const REG_AREAS = [
  "operations",
  "fnb",
  "rooms",
  "people",
  "finance",
  "safety",
  "maintenance",
  "intelligence",
] as const satisfies readonly NavGroupKey[];
