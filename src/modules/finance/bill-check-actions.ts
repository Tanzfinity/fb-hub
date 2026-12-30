"use server";

import { redirect } from "next/navigation";
import type { ActionResult } from "@/core/action-result";
import type { Json } from "@/lib/supabase/database.types";
import { finance, read, refuse } from "./action-tools";
import { checkLinesSchema, decideSchema, joinSchema } from "./schemas";

/** What the bill says for each delivered line. */
export async function saveCheck(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let saved = "";
  const result = await finance(fd, "finance.bills", async ({ ws, supabase, t, base }) => {
    const { bill, seen, lines } = await read(fd, checkLinesSchema, t);
    const { error } = await supabase.rpc("fin_check_bill", {
      p_org: ws.organisation.id,
      p_bill: bill,
      p_seen: seen,
      p_payload: { lines },
    });
    if (error) return refuse(error, t);
    saved = `${base}/finance/costs/${bill}`;
  });
  if (saved) redirect(saved);
  return result;
}

/** Joins a saved bill to its deliveries or its repair, or a credit note to the credits it closes. */
export async function joinBill(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let next = "";
  const result = await finance(fd, "finance.bills", async ({ ws, supabase, t, base }) => {
    const v = await read(fd, joinSchema, t);
    const org = { p_org: ws.organisation.id, p_seen: v.seen };
    const payload: Json | null = v.deliveries
      ? { deliveries: v.deliveries }
      : fd.has("repair")
        ? { repair: v.repair }
        : null;
    const { error } = payload
      ? await supabase.rpc("fin_check_bill", { ...org, p_bill: v.bill, p_payload: payload })
      : await supabase.rpc("fin_join_credit", {
          ...org,
          p_credit: v.bill,
          p_claims: v.closes ?? [],
        });
    if (error) return refuse(error, t);
    if (v.deliveries?.length) next = `${base}/finance/costs/${v.bill}?check=1`;
    return { message: t("bills.check.joined") };
  });
  if (next) redirect(next);
  return result;
}

/** One difference: ask for a credit, accept the price, or stop asking. */
export async function decideLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const v = await read(fd, decideSchema, t);
    const { error } = await supabase.rpc("fin_decide_line", {
      p_org: ws.organisation.id,
      p_bill: v.bill,
      p_seen: v.seen,
      p_line: v.lineId,
      p_part: v.part,
      p_decision: v.decision,
      p_reason: v.reason,
      p_new_cost: v.newCost && v.decision === "accept",
    });
    if (error) return refuse(error, t);
    return { message: t(`bills.check.did.${v.decision}`) };
  });
}
