"use server";

import type { ActionResult } from "@/core/action-result";
import { addDays, formatDate } from "@/core/time";
import { finance, read, refuse } from "./action-tools";
import { foodSplitSchema, stockValuesSchema } from "./gross-schemas";
import { addMonths } from "./months";

/** What the stock was worth at both ends of a month, for a business that counts it outside Taventra. One call for each that changed. */
export async function saveStockValues(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { locationId, month, changes } = await read(fd, stockValuesSchema, t);
    const saved: string[] = [];
    for (const { at, line, pence, was } of changes) {
      const on = addDays(at === "start" ? month : addMonths(month, 1), -1);
      const { error } = await supabase.rpc("fin_save_stock_value", {
        p_org: ws.organisation.id,
        p_location: locationId,
        p_line: line,
        p_on: on,
        p_pence: pence,
        p_was_pence: was,
      });
      const name = t("gross.type.of", { goods: t(`gross.type.${line}`), day: formatDate(on) });
      if (error && saved.length) {
        const reason =
          error.code === "22023"
            ? error.message
            : t(error.code === "55P03" ? "errors.busy" : "sales.failed");
        return {
          status: "error",
          message: t("sales.partly", { name, reason, saved: saved.join(", ") }),
        };
      }
      // Returned, not thrown: the page is brought up to date and shows the value that is saved now.
      if (error?.code === "22023")
        return { status: "error", message: t("sales.refused", { name, reason: error.message }) };
      if (error) return refuse(error, t);
      saved.push(name);
    }
    return { message: t(saved.length ? "gross.type.saved" : "sales.nothingChanged") };
  });
}

/** How much of the food and drink sales of a month was food; the rest is drink. An empty box takes it back. */
export async function saveFoodSplit(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { locationId, month, food, total } = await read(fd, foodSplitSchema, t);
    const { error } = await supabase.rpc("fin_save_food_split", {
      p_org: ws.organisation.id,
      p_location: locationId,
      p_month: month,
      p_food_pence: food,
      p_drink_pence: food === null ? null : total - food,
    });
    if (error) return refuse(error, t);
    return { message: t("gross.split.saved") };
  });
}
