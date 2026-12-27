"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { invalidInput, runAction } from "@/core/server-action";
import { refuse } from "./action-tools";
import type { CountEntry } from "./count-outbox";
import { MAX_PENCE } from "./money";
import { day } from "./schemas";

const pence = z.int().min(0).max(MAX_PENCE);
const note = z.int().min(0).max(999_999);
const entrySchema = z.object({
  clientId: z.uuid(),
  till: z.uuid(),
  day: day("day"),
  countedAt: z.iso.datetime(),
  payload: z.object({
    notes: z.strictObject({ "5000": note, "2000": note, "1000": note, "500": note }),
    coins_pence: pence,
    card_pence: pence.nullable(),
    reason: z.string().trim().min(2).max(500).nullable(),
    paid_out: z
      .array(z.strictObject({ what: z.string().trim().min(2).max(120), pence: pence.min(1) }))
      .max(30),
  }),
});

/**
 * Hands in the count of one till. Without two-step sign-in, unlike the rest of Finance: a team counts on a phone, and nothing but
 * the person's own count is ever shown to them. A count that is sent twice is stored once.
 */
export async function handInCount(entry: CountEntry): Promise<ActionResult> {
  const parsed = entrySchema.safeParse(entry);
  return runAction(
    { orgSlug: String(entry?.orgSlug ?? "") },
    { namespace: "finance", module: "finance", permissions: ["finance.count_till"] },
    async ({ ws, supabase, t }) => {
      if (!parsed.success) return invalidInput();
      const v = parsed.data;
      const { error } = await supabase.rpc("fin_hand_in_count", {
        p_org: ws.organisation.id,
        p_till: v.till,
        p_day: v.day,
        p_client_id: v.clientId,
        p_payload: { ...v.payload, counted_at: v.countedAt },
      });
      if (error) return refuse(error, t);
      return { message: t("close.count.handedIn") };
    },
  );
}
