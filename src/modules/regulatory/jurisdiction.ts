/**
 * UK nations for Regulatory Intelligence. Law is devolved, so an item can apply to some nations
 * only. A property's nation is stored on locations.nation (null = not set); the postcode only
 * suggests it, using the same rules as the HACCP plan.
 */
import type { Nation } from "@/core/nations";

export { NATIONS, suggestNation, type Nation } from "@/core/nations";

/**
 * Whether an item's nations cover the business's properties. "unknown" when a property has no nation
 * (or there are none) or the item's nations are not known: nothing is assumed not to apply.
 */
export function itemAppliesTo(
  itemNations: readonly Nation[],
  locationNations: readonly (Nation | null)[],
): "match" | "unknown" | "no_match" {
  if (itemNations.length === 0 || locationNations.length === 0) return "unknown";
  if (locationNations.some((n) => n !== null && itemNations.includes(n))) return "match";
  if (locationNations.some((n) => n === null)) return "unknown";
  return "no_match";
}
