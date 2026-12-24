import type { LayoutDoc } from "@/core/workspace-prefs-core";

/**
 * The new Home's saved layout (design 2026-12-23, section 5). It has its own surface: the old
 * Overview's arrangement stays saved under "dashboard", never read here and never written.
 */
export const HOME_SURFACE = "page:home";

/** Today's standard boxes, in order. Everything else a person can add starts hidden. */
export const TODAY_CARDS = ["today_plan", "on_shift", "jobs_by_area"] as const;
export type TodayCard = (typeof TODAY_CARDS)[number];
export const isTodayCard = (key: string): key is TodayCard =>
  (TODAY_CARDS as readonly string[]).includes(key);

/** The old Overview's cards that Home replaces itself, so they cannot be added twice. */
export const REPLACED_CARDS: ReadonlySet<string> = new Set(["header", "plan"]);

/** Added cards that start across the whole row. */
export const HOME_DEFAULT_WIDE = ["assistant", "needs_you_now", "more"] as const;

/** How the band is drawn: the approved Sunrise colours, or the person's own picture. */
export type Band = "sunrise" | "picture";
export const bandOf = (values: Record<string, unknown> | undefined): Band =>
  values?.band === "picture" ? "picture" : "sunrise";

/**
 * The layout to use: the person's own, else the standard one. A card the saved layout has never
 * heard of (switched on or built later) starts hidden, so nobody's Home changes on its own; a
 * standard box always shows unless it was hidden.
 */
export function homeDoc(allowed: readonly { key: string }[], pref: LayoutDoc | null): LayoutDoc {
  const order = pref?.order ?? [];
  const known = new Set(order);
  const hidden = new Set(pref?.hidden ?? []);
  for (const { key } of allowed) if (!known.has(key) && !isTodayCard(key)) hidden.add(key);
  return { order: [...order], hidden: [...hidden], ...(pref?.wide ? { wide: pref.wide } : {}) };
}
