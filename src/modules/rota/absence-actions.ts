"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";

/**
 * Sickness and absence (stream C). Each action goes workspace → rota module → (permission)
 * → Zod → one database function that checks the caller again:
 *   reportSick       the person: "I'm off sick today" (public.report_sick; no reason, no note)
 *   setSickReturn    the person or their manager: the day they are back (public.set_sick_return)
 *   recordNoShow     a rota manager, from the time-clock no-show flag (public.record_leave with
 *                    the business's No-show type, for the shift's date)
 */
const NS = "absence";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function reportSick(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ ws, supabase, t }) => {
    const { error } = await supabase.rpc("report_sick", { p_org: ws.organisation.id });
    if (error) await throwDbError(error);
    return { message: t("sickReported") };
  });
}

export async function setSickReturn(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ supabase, t }) => {
    const parsed = z
      .object({ requestId: z.uuid(), backOn: z.string().regex(DATE) })
      .safeParse({ requestId: fd.get("requestId"), backOn: fd.get("backOn") });
    if (!parsed.success) throw new ActionError(t("errors.backOn"));
    const { error } = await supabase.rpc("set_sick_return", {
      p_id: parsed.data.requestId,
      p_back_on: parsed.data.backOn,
    });
    if (error) await throwDbError(error);
    return { message: t("returnSaved") };
  });
}

export async function recordNoShow(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({ membershipId: z.uuid(), date: z.string().regex(DATE) })
        .safeParse({ membershipId: fd.get("membershipId"), date: fd.get("date") });
      if (!parsed.success) return invalidInput();
      const { data: type, error: typeError } = await supabase
        .from("leave_types")
        .select("id")
        .eq("organisation_id", ws.organisation.id)
        .eq("system_key", "no_show")
        .is("archived_at", null)
        .maybeSingle();
      if (typeError) await throwDbError(typeError);
      if (!type) throw new ActionError(t("errors.noShowType"));
      const { error } = await supabase.rpc("record_leave", {
        p_org: ws.organisation.id,
        p_membership: parsed.data.membershipId,
        p_type: type.id,
        p_from: parsed.data.date,
        p_to: parsed.data.date,
      });
      if (error) await throwDbError(error);
      return { message: t("noShowRecorded") };
    },
  );
}
