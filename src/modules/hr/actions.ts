"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { formatPence, poundsToPence } from "@/core/money";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";

/**
 * HR & Pay actions. The database decides who may do what: people can fill in
 * their own details; HR (hr.view) and pay (pay.manage) need two-step sign-in,
 * and every view or change of someone else's data is logged there.
 */

const NS = "hr";
const MODULE = { namespace: NS, module: "hr_pay" as const };
const PAY = { ...MODULE, permissions: ["pay.manage" as const] };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (max: number) => z.string().trim().max(max);

const detailsSchema = z.object({
  membershipId: z.uuid(),
  legal_name: text(120),
  date_of_birth: z.union([z.literal(""), z.string().regex(DATE)]),
  address_line1: text(120),
  address_line2: text(120),
  town: text(80),
  postcode: text(10),
  emergency_name: text(120),
  emergency_relationship: text(60),
  emergency_phone: text(30),
  payroll_id: text(40),
  ni: text(13),
  clearNi: z.enum(["on"]).optional(),
});

export async function saveHrDetails(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase, t }) => {
    const raw = Object.fromEntries(
      Object.keys(detailsSchema.shape).map((k) => [
        k,
        fd.get(k) ?? (k === "clearNi" ? undefined : ""),
      ]),
    );
    const parsed = detailsSchema.safeParse(raw);
    if (!parsed.success) throw new ActionError(t("errors.details"));
    const { membershipId, ni, clearNi, ...details } = parsed.data;
    if (details.legal_name && details.legal_name.length < 2)
      throw new ActionError(t("errors.details"));
    const { error } = await supabase.rpc("hr_save_personal", {
      p_membership: membershipId,
      p_details: details,
      // Blank keeps the stored number; "clear" removes it.
      p_ni: clearNi ? "" : ni ? ni : null,
    });
    if (error) await throwDbError(error);
    return { message: t("detailsSaved") };
  });
}

/** Shows a National Insurance number in full (logged in the database). */
export async function revealNi(_: ActionResult, fd: FormData) {
  return runAction(fd, MODULE, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("membershipId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase.rpc("hr_reveal_ni", { p_membership: id.data });
    if (error) await throwDbError(error);
    const ni = (data ?? "").replace(/^(..)(..)(..)(..)(.)$/, "$1 $2 $3 $4 $5");
    return { message: "", value: ni || t("niNone") };
  });
}

/** The checks of public.pay_rate_minimum, named as in payroll_checks. */
type PayWarning = "below_minimum" | "min_wage_no_dob" | "apprentice_year";

export async function setPayRate(_: ActionResult, fd: FormData) {
  return runAction(fd, PAY, async ({ supabase, t }) => {
    const parsed = z
      .object({
        membershipId: z.uuid(),
        payType: z.enum(["hourly", "salary"]),
        amount: z.string().trim().min(1).max(15),
        effectiveFrom: z.string().regex(DATE),
        note: text(200),
      })
      .safeParse({
        membershipId: fd.get("membershipId"),
        payType: fd.get("payType"),
        amount: fd.get("amount"),
        effectiveFrom: fd.get("effectiveFrom"),
        note: fd.get("note") ?? "",
      });
    if (!parsed.success) throw new ActionError(t("errors.pay"));
    const pence = poundsToPence(parsed.data.amount);
    if (!pence) throw new ActionError(t("errors.amount"));
    const { error } = await supabase.rpc("pay_set_rate", {
      p_membership: parsed.data.membershipId,
      p_pay_type: parsed.data.payType,
      p_amount_pence: pence,
      p_effective_from: parsed.data.effectiveFrom,
      p_note: parsed.data.note || null,
    });
    if (error) await throwDbError(error);
    // Saved whatever the answer: a rate below the minimum wage is a warning, not a block.
    if (parsed.data.payType === "hourly") {
      const { data: low, error: unchecked } = await supabase.rpc("pay_rate_minimum", {
        p_membership: parsed.data.membershipId,
        p_amount_pence: pence,
        p_effective_from: parsed.data.effectiveFrom,
      });
      if (unchecked) return { message: t("paySaved"), warning: t("payWarnings.not_checked") };
      const warning = low as { check: PayWarning; minimum_pence: number } | null;
      if (warning)
        return {
          message: t("paySaved"),
          warning: t(`payWarnings.${warning.check}`, {
            minimum: formatPence(warning.minimum_pence),
          }),
        };
    }
    return { message: t("paySaved") };
  });
}
