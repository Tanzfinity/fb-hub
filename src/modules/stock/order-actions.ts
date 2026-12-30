"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { MAX_DELIVERY_LINES, parseQuantity } from "./constants";
import { unitCostOf } from "./cost";

const orderSchema = z.object({
  locationId: z.uuid(),
  supplierId: z.uuid(),
  clientId: z.uuid(),
  expectedOn: z.preprocess((v) => (v ? v : null), z.iso.date().nullable()),
});

/** Writes down what was ordered from one supplier. Nothing is sent to the supplier. */
export async function saveOrder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let saved = "";
  const result = await runAction(
    fd,
    { namespace: "stock", module: "stock", permissions: ["stock.manage"] },
    async ({ ws, supabase, t, base }) => {
      const parsed = orderSchema.safeParse(Object.fromEntries(fd));
      const items = z.array(z.uuid()).max(MAX_DELIVERY_LINES).safeParse(fd.getAll("item"));
      if (!parsed.success || !items.success) return invalidInput();
      const d = parsed.data;
      const word = (name: string) => String(fd.get(name) ?? "").trim();
      const lines = items.data.flatMap((id) => {
        const typed = word(`quantity-${id}`);
        // An empty amount: it was not ordered.
        if (typed === "") return [];
        const quantity = parseQuantity(typed);
        if (quantity === null) throw new ActionError(t("errors.quantity"));
        if (quantity === 0) return [];
        const cost = unitCostOf(word(`price-${id}`), word(`per-${id}`));
        if (cost === undefined) throw new ActionError(t("errors.cost"));
        return [{ item_id: id, quantity, ...(cost === null ? {} : { unit_cost_exact: cost }) }];
      });
      if (!lines.length) throw new ActionError(t("order.save.nothing"));
      const { error } = await supabase.rpc("st_save_order", {
        p_organisation_id: ws.organisation.id,
        p_location_id: d.locationId,
        p_supplier_id: d.supplierId,
        p_lines: lines,
        p_expected_on: d.expectedOn,
        p_client_id: d.clientId,
      });
      if (error) await throwDbError(error);
      saved = `${base}/stock/order#on-order`;
    },
  );
  if (saved) redirect(saved);
  return result;
}

/** Nothing (more) of it will come. */
export async function endOrder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(
    fd,
    { namespace: "stock", module: "stock", permissions: ["stock.manage"] },
    async ({ ws, supabase, t }) => {
      const id = z.uuid().safeParse(fd.get("order"));
      if (!id.success) return invalidInput();
      const { data, error } = await supabase.rpc("st_cancel_order", {
        p_organisation_id: ws.organisation.id,
        p_order_id: id.data,
      });
      if (error) await throwDbError(error);
      return { message: t(data === "arrived" ? "order.open.ended" : "order.open.cancelled") };
    },
  );
}
