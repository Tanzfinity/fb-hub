/**
 * The 14 allergens (Annex II, Regulation 1169/2011), in the order the FSA lists
 * them. Mirrors public.allergens. Names come from the "allergens.names" messages;
 * see docs/ALLERGEN_SOURCES.md.
 */
export const ALLERGEN_KEYS = [
  "celery",
  "gluten",
  "crustaceans",
  "eggs",
  "fish",
  "lupin",
  "milk",
  "molluscs",
  "mustard",
  "peanuts",
  "sesame",
  "soybeans",
  "sulphites",
  "tree_nuts",
] as const;

export type AllergenKey = (typeof ALLERGEN_KEYS)[number];

/** Named cereals and nuts that must be given in words (FSA best practice ¶32). */
export const ALLERGEN_KINDS: Partial<Record<AllergenKey, readonly string[]>> = {
  gluten: ["wheat", "spelt", "khorasan", "rye", "barley", "oats"],
  tree_nuts: [
    "almond",
    "hazelnut",
    "walnut",
    "cashew",
    "pecan",
    "brazil",
    "pistachio",
    "macadamia",
  ],
};

export const INGREDIENT_STATUSES = [
  "not_checked",
  "contains",
  "may_contain",
  "not_present",
] as const;
export type IngredientStatus = (typeof INGREDIENT_STATUSES)[number];

export const INGREDIENT_SOURCES = ["spec_sheet", "label", "supplier", "other"] as const;

export const SPEC_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const SPEC_MAX_BYTES = 10 * 1024 * 1024;

export function isAllergenKey(value: string): value is AllergenKey {
  return (ALLERGEN_KEYS as readonly string[]).includes(value);
}
