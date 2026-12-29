"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { unionsFromForm } from "./form";
import { HOW } from "./types";

/**
 * The trade union statement. The government's words are stored by us and can't be changed here: a
 * business adds only its name and its unions. hr.view; the database asks for two-step sign-in, a
 * person within reach, and for the details the whole business.
 */
const OPTIONS = {
  namespace: "hr.union",
  module: "hr_pay" as const,
  permissions: ["hr.view" as const],
};

export async function saveUnionDetails(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        seen: z.coerce.number().int().min(0),
        employer: z.string().trim().min(2).max(160),
        changedOn: z.union([z.literal(""), z.iso.date()]),
        recognised: z.enum(["yes", "no"]),
        access: z.enum(["yes", "no"]),
      })
      .safeParse({
        seen: fd.get("seen"),
        employer: String(fd.get("employer") ?? ""),
        changedOn: String(fd.get("changedOn") ?? ""),
        recognised: fd.get("recognised"),
        access: fd.get("access"),
      });
    if (!parsed.success) throw new ActionError(t("errors.details"));
    const d = parsed.data;
    const unions = d.recognised === "yes" ? unionsFromForm(fd, "union") : [];
    const access = d.access === "yes" ? unionsFromForm(fd, "access") : [];
    if ((d.recognised === "yes" && !unions.length) || (d.access === "yes" && !access.length))
      throw new ActionError(t("errors.noUnion"));
    const { error } = await supabase.rpc("hr_save_union_details", {
      p_org: ws.organisation.id,
      p_seen: d.seen,
      p_employer: d.employer,
      p_unions: unions,
      p_access: access,
      p_changed_on: d.changedOn || null,
    });
    if (error) await throwDbError(error);
    return { message: t("detailsSaved") };
  });
}

export async function giveStatement(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const people = fd.getAll("person").map(String);
    if (!people.length) throw new ActionError(t("errors.nobody"));
    const parsed = z
      .object({
        people: z.array(z.uuid()).max(5000),
        how: z.enum(HOW),
        on: z.union([z.literal(""), z.iso.date()]),
      })
      .safeParse({ people, how: fd.get("how"), on: String(fd.get("on") ?? "") });
    if (!parsed.success) return invalidInput();
    const { data, error } = await supabase.rpc("hr_give_statement", {
      p_org: ws.organisation.id,
      p_members: parsed.data.people,
      p_how: parsed.data.how,
      p_on: parsed.data.how === "app" ? null : parsed.data.on || null,
    });
    if (error) await throwDbError(error);
    return { message: t("givenTo", { n: data ?? 0 }) };
  });
}
