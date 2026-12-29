"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { invalidInput, runAction } from "@/core/server-action";
import { throwCaseError } from "./cases/errors";

/** HR goals and the headcount plan. The database decides who may do what, at which property. */
const HR = {
  namespace: "hr.plan",
  module: "hr_pay" as const,
  permissions: ["hr.view" as const],
};
const read = (fd: FormData, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, String(fd.get(k) ?? "").trim()]));
/** "2027-03", as a month field sends it. */
const month = z
  .string()
  .regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
  .transform((m) => `${m}-01`);
const orNull = z.string().transform((v) => v || null);

export async function addHrGoal(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ ws, supabase, t }) => {
    const d = z
      .object({ title: z.string().min(3).max(200), due: z.union([z.literal(""), z.iso.date()]) })
      .safeParse(read(fd, ["title", "due"]));
    if (!d.success) return invalidInput();
    const { error } = await supabase.rpc("hr_add_hr_goal", {
      p_org: ws.organisation.id,
      p_title: d.data.title,
      p_due: d.data.due || null,
    });
    if (error) await throwCaseError(error, t);
    return { message: t("goals.added") };
  });
}

/** `remove` takes the change of that month out again. */
export async function saveHeadcount(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ ws, supabase, t }) => {
    const remove = fd.get("remove") === "1";
    const at = z
      .object({ place: z.uuid(), position: z.uuid(), from: month, seen: orNull })
      .safeParse(read(fd, ["place", "position", "from", "seen"]));
    const plan = z
      .object({
        places: z.string().regex(/^\d{1,4}$/),
        hours: z.string().regex(/^\d{1,2}([.,]\d)?$/),
        payType: z.enum(["hourly", "salary"]),
        department: z.union([z.literal(""), z.uuid()]),
      })
      .safeParse(read(fd, ["places", "hours", "payType", "department"]));
    if (!at.success || (!remove && !plan.success)) return invalidInput();
    const p = remove ? null : plan.data!;
    const { error } = await supabase.rpc("hr_save_headcount", {
      p_org: ws.organisation.id,
      p_location: at.data.place,
      p_position: at.data.position,
      p_month: at.data.from,
      p_places: p ? Number(p.places) : null,
      p_hours: p ? Number(p.hours.replace(",", ".")) : null,
      p_pay_type: p?.payType ?? null,
      p_department: p?.department || null,
      p_seen: at.data.seen,
    });
    if (error) await throwCaseError(error, t);
    return { message: t(remove ? "headcount.removed" : "headcount.saved") };
  });
}

/** The plan as the wages of a draft budget. Finance's own function writes them, with its own checks. */
export async function budgetFromHeadcount(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...HR, permissions: ["pay.manage", "finance.budget"] },
    async ({ ws, supabase, t }) => {
      const d = z
        .object({ budget: z.uuid(), seen: z.string().min(1).max(64) })
        .safeParse(read(fd, ["budget", "seen"]));
      if (!d.success) return invalidInput();
      const { error } = await supabase.rpc("hr_headcount_to_budget", {
        p_org: ws.organisation.id,
        p_budget: d.data.budget,
        p_accept: true,
        p_seen: d.data.seen,
      });
      if (error) await throwCaseError(error, t);
      return { message: t("budget.done") };
    },
  );
}
