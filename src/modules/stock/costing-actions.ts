"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import { ActionError, runAction, throwDbError } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import { costingProblem, costingSchema, priceSchema } from "./costing-schemas";

const NS = "stock";
const access = () => ({
  namespace: NS,
  module: "stock" as const,
  permissions: ["stock.manage" as const],
});

type Translate = (key: string) => string;

/** Costing needs the Allergens module too: dishes live there. */
function requireAllergens(ws: Workspace, t: Translate) {
  if (!ws.enabledModules.has("allergens")) throw new ActionError(t("costing.errors.modules"));
}

/** 22023 is the costing functions' "that input is not valid" (unknown item, unit, dish or site). */
async function costingDbError(error: PostgrestError, t: Translate): Promise<never> {
  if (error.code === "22023") throw new ActionError(t("costing.errors.invalid"));
  return throwDbError(error);
}

/** Saves what goes into a dish or sub-recipe, its portions and its target GP. */
export async function saveCosting(_: ActionResult, fd: FormData) {
  return runAction(fd, access(), async ({ ws, supabase, t }) => {
    requireAllergens(ws, t);
    const parsed = costingSchema.safeParse({
      recipeId: fd.get("recipeId"),
      yieldPortions: fd.get("yieldPortions") ?? "1",
      targetGp: fd.get("targetGp"),
      lines: fd.get("lines"),
    });
    if (!parsed.success) throw new ActionError(t(`costing.errors.${costingProblem(parsed.error)}`));
    const d = parsed.data;
    const { error } = await supabase.rpc("rc_save_costing", {
      p_org: ws.organisation.id,
      p_recipe: d.recipeId,
      p_yield: d.yieldPortions,
      p_target: d.targetGp,
      p_lines: d.lines,
    });
    if (error) await costingDbError(error, t);
    return { message: t("costing.saved") };
  });
}

/** Sets or removes a dish's selling price at one site. */
export async function saveDishPrice(_: ActionResult, fd: FormData) {
  return runAction(fd, access(), async ({ ws, supabase, t }) => {
    requireAllergens(ws, t);
    const parsed = priceSchema.safeParse({
      recipeId: fd.get("recipeId"),
      locationId: fd.get("locationId"),
      price: fd.get("price") ?? "",
      vatRate: fd.get("vatRate") ?? "20",
    });
    if (!parsed.success) throw new ActionError(t(`costing.errors.${costingProblem(parsed.error)}`));
    const d = parsed.data;
    const { error } = await supabase.rpc("rc_save_price", {
      p_org: ws.organisation.id,
      p_recipe: d.recipeId,
      p_location: d.locationId,
      p_price_pence: d.pricePence,
      p_vat: d.vatRate,
    });
    if (error) await costingDbError(error, t);
    return { message: t(d.pricePence === null ? "costing.priceRemoved" : "costing.priceSaved") };
  });
}
