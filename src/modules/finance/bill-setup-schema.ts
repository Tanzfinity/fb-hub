import { z } from "zod";
import { blank, day, pounds, tick } from "./schemas";

/** The form of Bills set-up. Each failure carries the name of a message under `finance.errors`. The database checks everything again. */

export const ROLE_MAY = ["no", "upto", "any"] as const;
export type RoleMay = (typeof ROLE_MAY)[number];
const amount = pounds("billLimit", { min: 1 });

export const billSetupSchema = z
  .looseObject({
    on: tick,
    from: z.unknown().optional(),
    small: pounds("billSmall", { min: 0 }),
    needsPhoto: tick,
    askOver: pounds("billAskOver", { min: 0 }),
    remind: z.coerce
      .number("billRemind")
      .int("billRemind")
      .min(1, "billRemind")
      .max(60, "billRemind"),
  })
  .transform((v, ctx) => {
    const refuse = (message: string) => ctx.addIssue({ code: "custom", message });
    const from = v.on ? day("billFrom").safeParse(blank(v.from)) : null;
    if (from && !from.success) refuse("billFrom");
    // One pair of fields for each role: may:{role} and upto:{role}.
    const limits = Object.entries(v).flatMap(([key, may]) => {
      if (!key.startsWith("may:") || !ROLE_MAY.includes(may as RoleMay)) return [];
      const role_id = key.slice(4);
      const read = may === "upto" ? amount.safeParse(v[`upto:${role_id}`]) : null;
      if (read && (!read.success || read.data === null)) refuse("billLimit");
      return [{ role_id, allowed: may !== "no", max_pence: read?.data ?? null }];
    });
    return {
      approve_from: from?.data ?? null,
      small_pence: v.small || null,
      // Not asked while approval is off, so what was chosen stays.
      ...(v.on ? { needs_photo: v.needsPhoto } : {}),
      ask_over_pence: v.askOver ?? 0,
      remind_days: v.remind,
      limits,
    };
  });
