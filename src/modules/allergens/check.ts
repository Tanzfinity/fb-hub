import { ALLERGEN_KEYS, isAllergenKey, type AllergenKey } from "./constants";
import type { ApprovedAllergen, ApprovedComponent } from "./format";

/**
 * Allergy check (staff only, nothing about the customer is stored). Sorts
 * dishes by the allergens a member of staff ticked. Wording rule: a dish with
 * nothing recorded is never called "safe" or "free from"; it shows who
 * approved the information and when. See docs/ALLERGEN_SOURCES.md §8.
 */
export type CheckDish = {
  id: string;
  name: string;
  category: string | null;
  needsReview: boolean;
  /** The approved (immutable) version, or null when the dish was never approved. */
  approved: {
    versionNo: number;
    approvedAt: string;
    approvedByName: string;
    allergens: ApprovedAllergen[];
    components: ApprovedComponent[];
  } | null;
};

export type CheckHit = {
  key: AllergenKey;
  status: "contains" | "may_contain";
  kinds: string[];
  /** The dish lines (components) the allergen comes from. */
  parts: string[];
  /** The ingredients recorded as the source. */
  sources: string[];
};

export type CheckResult = {
  contains: { dish: CheckDish; hits: CheckHit[] }[];
  mayContain: { dish: CheckDish; hits: CheckHit[] }[];
  /** Under review or never approved: staff must ask the kitchen. */
  notConfirmed: CheckDish[];
  noneRecorded: CheckDish[];
};

/** The ticked allergens from the query string: known keys only, once each, FSA order. */
export function parseSelected(value: string | string[] | undefined): AllergenKey[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  const set = new Set(list.filter(isAllergenKey));
  return ALLERGEN_KEYS.filter((k) => set.has(k));
}

/** `menu`: when given, only the dishes on that staff menu (recipe ids) are checked. */
export function allergyCheck(
  dishes: CheckDish[],
  selected: AllergenKey[],
  menu?: ReadonlySet<string>,
): CheckResult | null {
  if (!selected.length) return null;
  const wanted = new Set(selected);
  const result: CheckResult = { contains: [], mayContain: [], notConfirmed: [], noneRecorded: [] };
  for (const dish of dishes) {
    if (menu && !menu.has(dish.id)) continue;
    if (!dish.approved || dish.needsReview) {
      result.notConfirmed.push(dish);
      continue;
    }
    const components = dish.approved.components;
    const hits: CheckHit[] = dish.approved.allergens
      .filter((a) => wanted.has(a.key))
      .map((a) => ({
        key: a.key,
        status: a.status,
        kinds: a.kinds,
        parts: [
          ...new Set(
            components
              .filter((c) =>
                (a.status === "contains" ? c.contains : c.may_contain).some((x) => x.key === a.key),
              )
              .map((c) => c.label),
          ),
        ],
        sources: a.sources.filter(Boolean),
      }));
    if (hits.some((h) => h.status === "contains")) result.contains.push({ dish, hits });
    else if (hits.length) result.mayContain.push({ dish, hits });
    else result.noneRecorded.push(dish);
  }
  return result;
}
