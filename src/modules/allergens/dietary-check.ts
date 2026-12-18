import { allergyCheck, parseSelected, type CheckDish, type CheckResult } from "./check";
import type { AllergenKey } from "./constants";

/** One line of an event's dietary list (guest label, guests, requirement, allergen keys). */
export type DietaryLine = {
  guest_label: string;
  guests: number;
  requirement: string;
  allergens: string[];
};

export type DietaryLineCheck = {
  line: DietaryLine;
  /** Known allergen keys on the line, FSA order. */
  allergens: AllergenKey[];
  /** The Allergy check for those allergens on the menu's dishes; null when none are ticked. */
  result: CheckResult | null;
};

/**
 * Checks an event's dietary list against a staff menu (staff only; nothing is stored). Each
 * line runs the Allergy check for its own allergens on the menu's dishes. A line with no known
 * allergen gets no result: the kitchen must judge it.
 */
export function dietaryCheck(
  lines: DietaryLine[],
  dishes: CheckDish[],
  menu: ReadonlySet<string>,
): DietaryLineCheck[] {
  return lines.map((line) => {
    const allergens = parseSelected(line.allergens);
    return { line, allergens, result: allergyCheck(dishes, allergens, menu) };
  });
}
