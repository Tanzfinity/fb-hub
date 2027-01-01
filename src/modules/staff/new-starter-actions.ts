"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { CHECKIN_DAYS, KEEP_MONTHS, RATINGS } from "./new-starters";

const NEW_STARTERS = {
  namespace: "staff",
  module: "staff" as const,
  permissions: ["staff.new_starters" as const],
};

const buddySchema = z.object({
  membershipId: z.uuid(),
  buddyId: z.union([z.uuid(), z.literal("")]).default(""),
});

const checkinSchema = z.object({
  membershipId: z.uuid(),
  day: z.coerce
    .number()
    .int()
    .refine((d) => (CHECKIN_DAYS as readonly number[]).includes(d)),
  rating: z.enum(RATINGS),
  note: z.string().trim().max(500).default(""),
});

/** Sets or clears a new starter's buddy. The database checks the person and the buddy. */
export async function setNewStarterBuddy(_: ActionResult, fd: FormData) {
  return runAction(fd, NEW_STARTERS, async ({ ws, supabase, t }) => {
    const parsed = buddySchema.safeParse(Object.fromEntries(fd));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("ns_set_buddy", {
      p_org: ws.organisation.id,
      p_membership: parsed.data.membershipId,
      p_buddy: parsed.data.buddyId || null,
    });
    if (error?.code === "22023") return invalidInput();
    if (error) await throwDbError(error);
    return {
      message: t(parsed.data.buddyId ? "newStarters.buddySaved" : "newStarters.buddyCleared"),
    };
  });
}

/** Records (or corrects) a day 7/30/60/90 check-in. */
export async function recordNewStarterCheckin(_: ActionResult, fd: FormData) {
  return runAction(fd, NEW_STARTERS, async ({ ws, supabase, t }) => {
    const parsed = checkinSchema.safeParse(Object.fromEntries(fd));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("ns_record_checkin", {
      p_org: ws.organisation.id,
      p_membership: parsed.data.membershipId,
      p_day: parsed.data.day,
      p_rating: parsed.data.rating,
      p_note: parsed.data.note || null,
    });
    if (error?.code === "22023") return invalidInput();
    if (error) await throwDbError(error);
    return { message: t("newStarters.checkinSaved") };
  });
}

/**
 * How long a new starter's plan and check-ins are kept, in a business without HR & Payroll. With it, HR settings is the
 * place for every keeping time, and the database refuses it here.
 */
export async function setNewStarterKeepMonths(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...NEW_STARTERS, permissions: ["org.manage" as const] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({
          months: z.coerce.number().refine((m) => KEEP_MONTHS.some((k) => k === m)),
          now: z.coerce.number().int(),
        })
        .safeParse({ months: fd.get("months"), now: fd.get("now") });
      if (!parsed.success) return invalidInput();
      const { months, now } = parsed.data;
      if (months < now && fd.get("understood") !== "on")
        throw new ActionError(t("newStarters.keep.notUnderstood"));
      const { error } = await supabase.rpc("ns_set_keep_months", {
        p_org: ws.organisation.id,
        p_months: months,
        p_seen: now,
      });
      if (error) await throwDbError(error);
      return { message: t("newStarters.keep.saved", { months }) };
    },
  );
}
