import { z } from "zod";
import { poundsToPence } from "@/core/money";
import {
  GUEST_AREAS,
  GUEST_CAUSES,
  GUEST_OUTCOMES,
  GUEST_RECOVERIES,
  MAX_RECOVERY_PENCE,
} from "../constants";

/** Pounds as typed ("", "0", "12.50", "£5") → pence, 0 to £5,000. */
const cost = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "" || /^£?0+(\.0{1,2})?$/.test(v)) return 0;
    const p = poundsToPence(v);
    if (p === null || p > MAX_RECOVERY_PENCE) {
      ctx.addIssue({ code: "custom", message: "cost" });
      return z.NEVER;
    }
    return p;
  });

export const recoverySchema = z.object({
  issueId: z.string().uuid(),
  area: z.enum(GUEST_AREAS),
  cause: z.enum(GUEST_CAUSES),
  recovery: z.array(z.enum(GUEST_RECOVERIES)).min(1).max(GUEST_RECOVERIES.length),
  cost,
  outcome: z.enum(GUEST_OUTCOMES),
});
/** The fields of "Putting it right" as one text, to tell whether anybody changed them. */
export function recoveryKey(r: {
  area: string;
  cause: string;
  recovery: string[];
  cost: string;
  outcome: string;
}): string {
  return JSON.stringify([r.area, r.cause, [...r.recovery].sort(), r.cost.trim(), r.outcome]);
}
export type RecoveryInput = z.infer<typeof recoverySchema>;
