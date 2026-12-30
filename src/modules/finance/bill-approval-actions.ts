"use server";

import type { ActionResult } from "@/core/action-result";
import { finance, read, refuse } from "./action-tools";
import { billDecisionSchema } from "./schemas";

/** Approves a bill, sends it back with a question, or asks for approval again. The database decides who may. */
export async function decideBill(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const again = fd.get("decision") === "send";
  return finance(
    fd,
    again ? "finance.bills" : "finance.approve_bills",
    async ({ ws, supabase, t, base }) => {
      const v = await read(fd, billDecisionSchema, t);
      const { error } = await supabase.rpc("fin_decide_bill", {
        p_org: ws.organisation.id,
        p_bill: v.bill,
        p_seen: v.seen,
        p_decision: v.decision,
        p_note: v.note ?? null,
      });
      if (error) return refuse(error, t);
      return {
        message: t(`bills.approve.did.${v.decision}`),
        next: again
          ? undefined
          : { href: `${base}/finance/costs`, label: t("bills.approve.allBills") },
      };
    },
  );
}
