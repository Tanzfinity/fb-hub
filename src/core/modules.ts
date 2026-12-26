/**
 * Module keys. Mirrors public.modules (seeded by migrations).
 * Module availability is decided ONLY by the central entitlement system
 * (organisation_modules + private.module_enabled() in RLS, and requireModule()
 * on the server). Never hardcode plan or subscription checks elsewhere.
 */
export const MODULE_KEYS = [
  "daily_operations",
  "sop_library",
  "food_safety",
  "allergens",
  "staff",
  "rota",
  "time_attendance",
  "hr_pay",
  "tasks",
  "handovers",
  "incidents",
  "briefings",
  "menu_knowledge",
  "stock",
  "events",
  "maintenance",
  "audits",
  "reporting",
  "assistant",
  "pms",
  "housekeeping",
  "spa",
  "regulatory_intelligence",
  "finance",
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];

export const BUSINESS_TYPES = [
  "restaurant",
  "coffee_shop",
  "cafe",
  "pub",
  "bar",
  "hotel",
  "bnb",
  "catering",
  "group",
  "other",
] as const;

export type BusinessType = (typeof BUSINESS_TYPES)[number];
