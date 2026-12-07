"use server";

import { z } from "zod";
import { getPropertyScope } from "@/core/properties";
import { SLUG_PATTERN } from "@/core/schemas";
import { ActionError, runAction } from "@/core/server-action";
import { londonToday } from "@/core/time";
import { loadAllergenCounts, loadFoodSafetyWeek } from "./data";
import { buildCalendarMonth } from "./calendar-month";
import { foodSafetyScore, type Ratio } from "./shape";
import { isMonth } from "./format";
import { gates } from "./gates";
import type { CalendarMonthView } from "./calendar-view";

/**
 * Reads the overview makes after its first paint, so they do not hold up (or re-run) the
 * whole page: another calendar month, and the food safety figures below the fold. Each one
 * resolves the workspace from the slug (signed in, a member), checks the card's own gate,
 * validates its input and then reads under the person's RLS. Nothing is cached between
 * requests and nothing is written.
 */

const slug = z.string().regex(SLUG_PATTERN);
const READ = { namespace: "app.dashboard", revalidate: false } as const;

/** The card shows its own warning; nothing about the cause goes to the browser. */
type Failure = { status: "error" };

export type CalendarMonthResult = { status: "ok"; view: CalendarMonthView } | Failure;

export async function loadCalendarMonth(input: {
  orgSlug: string;
  month: string;
}): Promise<CalendarMonthResult> {
  const orgSlug = slug.safeParse(input?.orgSlug);
  if (!orgSlug.success) return { status: "error" };
  const result = await runAction({ orgSlug: orgSlug.data }, READ, async ({ ws, t }) => {
    if (!gates.events(ws) && !gates.leave(ws)) throw new ActionError(t("calendar.loadFailed"));
    const month = z.string().refine(isMonth).safeParse(input.month);
    if (!month.success) throw new ActionError(t("calendar.loadFailed"));
    const scope = await getPropertyScope(ws);
    const view = await buildCalendarMonth(ws, scope, londonToday(), month.data);
    if (!view) throw new ActionError(t("calendar.loadFailed"));
    return { data: view };
  });
  return result.status === "success" && result.data
    ? { status: "ok", view: result.data as CalendarMonthView }
    : { status: "error" };
}

export type FoodSafetyFigures = {
  /** Temperatures and cleaning over the last 7 days (null when they could not be read). */
  parts: { temperatures: Ratio; cleaning: Ratio } | null;
  /** "3 deliveries, 1 rejected or with an issue" (null when not read). */
  deliveries: string | null;
  /** "Dishes approved: 5 of 7" (null without allergens or when not read). */
  dishes: string | null;
  failed: boolean;
};
export type FoodSafetyFiguresResult = { status: "ok"; figures: FoodSafetyFigures } | Failure;

export async function loadFoodSafetyFigures(input: {
  orgSlug: string;
}): Promise<FoodSafetyFiguresResult> {
  const orgSlug = slug.safeParse(input?.orgSlug);
  if (!orgSlug.success) return { status: "error" };
  const result = await runAction({ orgSlug: orgSlug.data }, READ, async ({ ws, t }) => {
    if (!gates.foodSafety(ws)) throw new ActionError(t("foodSafety.loadFailed"));
    const scope = await getPropertyScope(ws);
    const [week, allergens] = await Promise.all([
      loadFoodSafetyWeek(ws, scope, londonToday()),
      loadAllergenCounts(ws),
    ]);
    // The checks part of the score comes from the page (the same read as the checks chart).
    const score = week.data ? foodSafetyScore(week.data) : null;
    const figures: FoodSafetyFigures = {
      parts: score ? { temperatures: score.temperatures, cleaning: score.cleaning } : null,
      deliveries: score
        ? t("foodSafety.deliveries", {
            total: score.deliveries.total,
            problems: score.deliveries.problems,
          })
        : null,
      dishes: allergens.data
        ? t("foodSafety.dishes", {
            approved: allergens.data.approved,
            total: allergens.data.total,
          })
        : null,
      failed: week.error === "failed" || allergens.error === "failed",
    };
    return { data: figures };
  });
  return result.status === "success" && result.data
    ? { status: "ok", figures: result.data as FoodSafetyFigures }
    : { status: "error" };
}
