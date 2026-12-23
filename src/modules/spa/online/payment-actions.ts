"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { formatPence, poundsToPence } from "@/core/money";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { callSpaPay } from "./pay-call";
import { failureWord } from "./payments";

const schema = z.object({
  bookingId: z.uuid(),
  kind: z.enum(["fee", "refund"]),
  amount: z.string().max(20),
  reason: z.string().trim().min(1).max(300),
});

/**
 * Charges the saved card, or gives money back. A person decides each time (spa.charge). The database
 * checks the amount and writes it down first; the spa-pay Edge Function then sends exactly that row.
 */
export async function moveMoneyAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: "spa.payments", module: "spa", permissions: ["spa.charge"] },
    async ({ ws, supabase, t }) => {
      const parsed = schema.safeParse(Object.fromEntries(fd));
      if (!parsed.success) {
        if (parsed.error.issues.some((i) => i.path[0] === "reason")) {
          throw new ActionError(t("errors.reason"));
        }
        return invalidInput();
      }
      const d = parsed.data;
      const pence = poundsToPence(d.amount);
      if (!pence || pence > 10_000_000) throw new ActionError(t("errors.amount"));
      const { data: id, error } = await supabase.rpc(
        d.kind === "fee" ? "spa_pay_fee" : "spa_pay_refund",
        {
          p_org: ws.organisation.id,
          p_booking: d.bookingId,
          p_amount_pence: pence,
          p_reason: d.reason,
        },
      );
      if (error) {
        // the database's own plain-English reason
        if (error.code === "22023" || error.code === "23505") throw new ActionError(error.message);
        return throwDbError(error);
      }
      await callSpaPay({ action: "run", payment: id });
      const { data: row } = await supabase
        .from("spa_payments")
        .select("state, failure_code")
        .eq("id", id)
        .maybeSingle();
      const price = formatPence(pence);
      if (row?.state === "failed") {
        return {
          message: t(`${d.kind}.failed`, {
            price,
            why: t(`failures.${failureWord(row.failure_code)}` as never),
          }),
        };
      }
      return { message: t(`${d.kind}.${row?.state === "paid" ? "done" : "waiting"}`, { price }) };
    },
  );
}
