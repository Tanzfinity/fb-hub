"use server";

import type { ActionResult } from "@/core/action-result";
import { formatDate } from "@/core/time";
import { finance, read, refuse } from "./action-tools";
import { heldSchema } from "./held-schemas";

/** What a property holds for others at the end of a day. One call for each kind that changed. */
export async function saveHeld(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { locationId, on, changes } = await read(fd, heldSchema, t);
    const saved: string[] = [];
    for (const { kind, pence, was } of changes) {
      const { error } = await supabase.rpc("fin_save_held", {
        p_org: ws.organisation.id,
        p_location: locationId,
        p_kind: kind,
        p_on: on,
        p_pence: pence,
        p_was_pence: was,
      });
      const name = t("held.type.of", { kind: t(`held.type.${kind}`), day: formatDate(on) });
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
      // Returned, not thrown: the page is brought up to date and shows the amount that is saved now.
      if (error?.code === "22023")
        return { status: "error", message: t("sales.refused", { name, reason: error.message }) };
      if (error) return refuse(error, t);
      saved.push(name);
    }
    return { message: t(saved.length ? "held.type.saved" : "sales.nothingChanged") };
  });
}
