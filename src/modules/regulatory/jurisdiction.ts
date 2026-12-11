/**
 * UK nations for Regulatory Intelligence. Law is devolved, so an item can apply to some nations
 * only. A property's nation is stored on locations.nation (null = not set); the postcode only
 * suggests it, using the same rules as the HACCP plan.
 */
export { NATIONS, suggestNation, type Nation } from "@/core/nations";
