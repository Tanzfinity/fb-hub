import type { DashCard } from "./registry";

/**
 * Below 768 px everything is one column, in the phone board's order (08/12/2026): the navy
 * hero, Operational Health, Key Priorities, the Manager Assistant card; then today's figures
 * (2 x 2), Today's Plan, the rest of the board, and the cards that are not on the board.
 */
export const PHONE_ORDER: Record<DashCard["key"], string> = {
  header: "order-0",
  health: "order-1",
  priorities: "order-2",
  assistant: "order-3",
  key_figures: "order-4",
  plan: "order-5",
  health_areas: "order-6",
  covers_forecast: "order-7",
  today_glance: "order-8",
  needs_you_now: "order-9",
  food_safety: "order-10",
  calendar: "order-11",
  checks_week: "order-12",
  rooms_week: "order-13",
  last_week: "order-14",
  more: "order-15",
};

/** Cards that start full width when a person arranges the Overview themselves; the rest are half. */
export const DASHBOARD_DEFAULT_WIDE = ["assistant", "needs_you_now", "more"] as const;

/** Phone order classes by position, for a person's own card order (customise mode). */
export const ORDER_AT = [
  "order-0",
  "order-1",
  "order-2",
  "order-3",
  "order-4",
  "order-5",
  "order-6",
  "order-7",
  "order-8",
  "order-9",
  "order-10",
  "order-11",
  "order-12",
  "order-13",
  "order-14",
  "order-15",
] as const;

/**
 * The phone order class for a card: its place in the person's own order when they have one
 * (the header always first), otherwise the board's PHONE_ORDER.
 */
export function phoneOrderClass(key: DashCard["key"], custom: readonly string[] | null): string {
  if (!custom) return PHONE_ORDER[key];
  if (key === "header") return ORDER_AT[0];
  const i = custom.indexOf(key);
  return ORDER_AT[Math.min(i < 0 ? ORDER_AT.length - 1 : i + 1, ORDER_AT.length - 1)];
}

type OrderDoc = { order?: unknown; hidden?: unknown } | null | undefined;
const hasKeys = (v: unknown) => Array.isArray(v) && v.some((k) => typeof k === "string");

/**
 * Whose order the phone follows. `shown` is the list layoutFor produced: the person's own
 * preference when they saved one, otherwise the template. So it is a chosen order only when
 * the doc it came from set one: the person's own order when they saved one; the template's
 * when they saved nothing. A person who only hid cards keeps the board's phone order (layoutFor
 * then ignores the template, so `shown` would be in the plain card order, not a chosen one).
 */
export function phoneOrderFor(
  shown: readonly string[],
  template: { doc: OrderDoc },
  pref: OrderDoc,
): string[] | null {
  const prefSaved = !!pref && (hasKeys(pref.order) || hasKeys(pref.hidden));
  const doc = prefSaved ? pref : template.doc;
  return doc && hasKeys(doc.order) ? [...shown] : null;
}

/**
 * The height each card will have, so streaming in does not shift the page. The header is the
 * phone hero (about 250 px) below 768 px and the greeting band above it.
 */
export const SKELETON: Record<DashCard["key"], string> = {
  header: "h-[250px] md:h-[84px]",
  assistant: "h-[132px]",
  health: "h-[112px] sm:h-[128px]",
  key_figures: "h-[280px] xl:h-[132px]",
  priorities: "h-[300px]",
  plan: "h-[300px]",
  health_areas: "h-[220px]",
  covers_forecast: "h-[320px]",
  today_glance: "h-[150px]",
  checks_week: "h-[300px]",
  rooms_week: "h-[320px]",
  last_week: "h-[220px]",
  needs_you_now: "h-[560px]",
  calendar: "h-[440px]",
  food_safety: "h-[440px]",
  more: "h-64",
};

/**
 * Review M3 (09/12/2026): the overview's figures (checks, repairs, food safety, covers, rooms)
 * are for the whole property; none is limited to a department. A department-level person who
 * lands here is told so under the greeting ("At this property"). Management runs the whole
 * property already; staff get their own home.
 */
export function showsPropertyWideNote(level: "management" | "department" | "staff"): boolean {
  return level === "department";
}

/** The most cards a person can have on the phone Overview, so it never becomes a long scroll. */
export const PHONE_MAX_CARDS = 5;

/** The phone Overview's cards when the person has not chosen (approved spec, 12/12/2026). */
export const PHONE_DEFAULT_CARDS = ["assistant", "priorities", "plan"] as const;

/** Where the person's own phone list is saved (member_preferences; no database change). */
export const PHONE_SURFACE = "page:dashboard/phone";

/**
 * The cards a person sees on the phone Overview, in order: their saved list (`order` under
 * PHONE_SURFACE) when they have one, otherwise the default three. Only cards in `allowed` (their
 * modules and permissions), never the header, no repeats, at most PHONE_MAX_CARDS. Presentation
 * only: it can never show a card the person is not allowed.
 */
export function phoneCardsFor(
  allowed: readonly string[],
  pref: { order?: unknown } | null | undefined,
): string[] {
  const chosen: readonly unknown[] = Array.isArray(pref?.order) ? pref.order : PHONE_DEFAULT_CARDS;
  const out: string[] = [];
  for (const key of chosen) {
    if (typeof key !== "string" || key === "header") continue;
    if (!allowed.includes(key) || out.includes(key)) continue;
    out.push(key);
    if (out.length === PHONE_MAX_CARDS) break;
  }
  return out;
}
