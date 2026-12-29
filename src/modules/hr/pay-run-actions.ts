"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { MAX_COLUMNS, PAYROLL_FIGURES } from "@/core/integrations/payroll/columns";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";

/** Payroll files. The database decides: pay.manage, two-step sign-in, and everybody in the file within reach. */
const OPTIONS = {
  namespace: "hr.payRun",
  module: "hr_pay" as const,
  permissions: ["pay.manage" as const],
};
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const orNull = z.union([z.literal(""), z.uuid()]).transform((v) => v || null);

export async function makePayRun(_: ActionResult, fd: FormData) {
  let to = "";
  const result = await runAction(fd, OPTIONS, async ({ ws, supabase, base }) => {
    const parsed = z
      .object({ from: day, to: day, location: orNull, seen: orNull })
      .safeParse(Object.fromEntries(["from", "to", "location", "seen"].map((k) => [k, fd.get(k)])));
    if (!parsed.success) return invalidInput();
    const asked = Number(fd.get("asked")) || 0;
    const { data, error } = await supabase.rpc("pay_make_run", {
      p_org: ws.organisation.id,
      p_from: parsed.data.from,
      p_to: parsed.data.to,
      p_location: parsed.data.location,
      p_seen: parsed.data.seen,
      // Every question that was on the page has its tick; the database decides if one was needed.
      p_sure: asked > 0 && fd.getAll("sure").length >= asked,
    });
    if (error) await throwDbError(error);
    to = `${base}/staff/pay/file/${data}`;
  });
  if (to && result.status === "success") redirect(to);
  return result;
}

export async function takeBackPayRun(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("id"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("pay_take_back_run", {
      p_id: id.data,
      p_not_paid: fd.get("notPaid") === "on",
    });
    if (error) await throwDbError(error);
    return { message: t("takenBack") };
  });
}

export async function savePayLayout(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    let raw: unknown;
    try {
      raw = JSON.parse(String(fd.get("columns")));
    } catch {
      return invalidInput();
    }
    const parsed = z
      .array(
        z.object({
          heading: z.string().trim().min(1).max(80),
          key: z.union([z.literal(""), z.enum(PAYROLL_FIGURES)]),
        }),
      )
      .max(MAX_COLUMNS)
      .safeParse(raw);
    if (!parsed.success) throw new ActionError(t("errors.columns"));
    const { error } = await supabase.rpc("pay_save_file_layout", {
      p_org: ws.organisation.id,
      p_seen: String(fd.get("seen") ?? "") || null,
      p_columns: parsed.data,
    });
    if (error) await throwDbError(error);
    return { message: t(parsed.data.length ? "columnsSaved" : "columnsRemoved") };
  });
}
