"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { poundsToPence } from "@/core/money";
import { ActionError, runAction, throwDbError } from "@/core/server-action";
import { BENEFIT_KINDS, MEMBER_STATES } from "./benefits";

const OPTIONS = {
  namespace: "hr.benefits",
  module: "hr_pay" as const,
  permissions: ["hr.view" as const],
};
const fields = (fd: FormData, names: string[]) =>
  Object.fromEntries(names.map((k) => [k, fd.get(k) ?? undefined]));

export async function saveBenefit(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        id: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
        seen: z.string().transform((v) => v || null),
        kind: z.enum(BENEFIT_KINDS),
        name: z.string().trim().min(2).max(120),
        provider: z.string().trim().max(120),
        about: z.string().trim().max(1000),
        who_for: z.string().trim().max(200),
        link: z.string().trim().max(300),
      })
      .safeParse(
        fields(fd, ["id", "seen", "kind", "name", "provider", "about", "who_for", "link"]),
      );
    if (!parsed.success) throw new ActionError(t("errors.benefit"));
    const { id, seen, ...payload } = parsed.data;
    const { error } = await supabase.rpc("hr_save_benefit", {
      p_org: ws.organisation.id,
      p_id: id,
      p_seen: seen,
      p_payload: { ...payload, ended: fd.get("ended") === "on" },
    });
    if (error) await throwDbError(error);
  });
}

export async function setBenefitMember(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z
      .object({
        benefitId: z.uuid(),
        membershipId: z.uuid(),
        state: z.enum(MEMBER_STATES),
        on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        note: z.string().trim().max(300).default(""),
        shares: z
          .string()
          .trim()
          .regex(/^\d{0,9}$/)
          .default(""),
        every: z.enum(["month", "year"]).default("month"),
      })
      .safeParse(
        fields(fd, ["benefitId", "membershipId", "state", "on", "note", "shares", "every"]),
      );
    if (!parsed.success) throw new ActionError(t("errors.member"));
    const d = parsed.data;
    // Only sent by a form that shows the amount: without it, the amount stays as it is.
    const amount = fd.get("amount");
    let money = {};
    if (typeof amount === "string") {
      const pence = amount.trim() ? poundsToPence(amount) : null;
      if (amount.trim() && !pence) throw new ActionError(t("errors.amount"));
      money = { amount_pence: pence, amount_every: d.every };
    }
    const { error } = await supabase.rpc("hr_set_benefit_member", {
      p_benefit: d.benefitId,
      p_membership: d.membershipId,
      p_payload: {
        state: d.state,
        on_date: d.on,
        note: d.note,
        ...(d.shares ? { shares: d.shares } : {}),
        ...money,
      },
    });
    if (error) await throwDbError(error);
  });
}
