"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { requireUser } from "@/core/auth";
import { uuidSchema } from "@/core/schemas";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";

/** Platform-admin actions. The database (RLS + private.is_platform_admin) is the real check. */
async function asAdmin(
  fn: (
    supabase: Awaited<ReturnType<typeof createClient>>,
    t: (k: string) => string,
  ) => Promise<string>,
): Promise<ActionResult> {
  const t = (await getTranslations("platformAdmin.messages")) as unknown as (k: string) => string;
  await requireUser("/admin");
  const supabase = await createClient();
  const { data: admin } = await loaded(supabase.rpc("am_platform_admin"));
  if (!admin) return { status: "error", message: t("forbidden"), at: Date.now() };
  try {
    const message = await fn(supabase, t);
    revalidatePath("/admin", "layout");
    return { status: "success", message, at: Date.now() };
  } catch (e) {
    return { status: "error", message: (e as Error).message || t("generic"), at: Date.now() };
  }
}

const emailSchema = z.email().max(254);

export async function grantAccess(_: ActionResult, fd: FormData) {
  return asAdmin(async (supabase, t) => {
    const email = emailSchema.safeParse(
      String(fd.get("email") ?? "")
        .trim()
        .toLowerCase(),
    );
    if (!email.success) throw new Error(t("invalidEmail"));
    const note =
      String(fd.get("note") ?? "")
        .trim()
        .slice(0, 500) || null;
    const { error } = await supabase.from("access_grants").insert({ email: email.data, note });
    if (error && error.code !== "23505") throw new Error(t("generic"));
    const requestId = uuidSchema.safeParse(fd.get("requestId"));
    if (requestId.success) {
      const { data: auth } = await loaded(supabase.auth.getUser());
      const { error: requestError } = await supabase
        .from("access_requests")
        .update({
          status: "granted",
          handled_by: auth.user?.id ?? null,
          handled_at: new Date().toISOString(),
        })
        .eq("id", requestId.data);
      if (requestError) throw new Error(t("generic"));
    }
    await supabase.rpc("admin_log_access", { p_action: "access.granted", p_email: email.data });
    return t("granted");
  });
}

export async function declineRequest(_: ActionResult, fd: FormData) {
  return asAdmin(async (supabase, t) => {
    const id = uuidSchema.safeParse(fd.get("requestId"));
    if (!id.success) throw new Error(t("generic"));
    const { data: auth } = await loaded(supabase.auth.getUser());
    const { error } = await supabase
      .from("access_requests")
      .update({
        status: "declined",
        handled_by: auth.user?.id ?? null,
        handled_at: new Date().toISOString(),
      })
      .eq("id", id.data);
    if (error) throw new Error(t("generic"));
    const { data: req } = await loaded(
      supabase.from("access_requests").select("email").eq("id", id.data).maybeSingle(),
    );
    if (req)
      await supabase.rpc("admin_log_access", { p_action: "access.declined", p_email: req.email });
    return t("declined");
  });
}

export async function revokeAccess(_: ActionResult, fd: FormData) {
  return asAdmin(async (supabase, t) => {
    const email = emailSchema.safeParse(String(fd.get("email") ?? ""));
    if (!email.success) throw new Error(t("generic"));
    const { error } = await supabase.from("access_grants").delete().eq("email", email.data);
    if (error) throw new Error(t("generic"));
    await supabase.rpc("admin_log_access", { p_action: "access.revoked", p_email: email.data });
    return t("revoked");
  });
}

// Businesses -------------------------------------------------------------------------

const MODULE_KEY = /^[a-z_]{2,40}$/;
const dbMessage = (error: { code?: string; message?: string }, fallback: string) =>
  error.code === "P0001" && error.message ? error.message : fallback;

export async function setBusinessSuspension(_: ActionResult, fd: FormData) {
  return asAdmin(async (supabase, t) => {
    const org = uuidSchema.safeParse(fd.get("organisationId"));
    const suspend = fd.get("suspend") === "1";
    const reason = String(fd.get("reason") ?? "")
      .trim()
      .slice(0, 300);
    if (!org.success) throw new Error(t("generic"));
    const { error } = await supabase.rpc("admin_set_suspension", {
      p_org: org.data,
      p_suspend: suspend,
      p_reason: reason || null,
    });
    if (error) throw new Error(dbMessage(error, t("generic")));
    return suspend ? t("suspended") : t("reactivated");
  });
}

// Plans and grants (contracts are signed outside the app; no payments here) -------------

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)));
const optionalDate = z.union([dateSchema, z.literal("")]).transform((v) => v || null);
const noteSchema = z
  .string()
  .max(200)
  .transform((v) => v.trim() || null);
const PLAN_KEY = /^[a-z][a-z0-9_]{1,40}$/;

const grantSchema = z.object({
  organisationId: uuidSchema,
  from: optionalDate,
  to: optionalDate,
  note: noteSchema,
});

function readGrant(fd: FormData) {
  return grantSchema.safeParse({
    organisationId: fd.get("organisationId"),
    from: String(fd.get("from") ?? ""),
    to: String(fd.get("to") ?? ""),
    note: String(fd.get("note") ?? ""),
  });
}

export async function grantPlan(_: ActionResult, fd: FormData) {
  return asAdmin(async (supabase, t) => {
    const grant = readGrant(fd);
    const plan = String(fd.get("plan") ?? "");
    if (!grant.success) throw new Error(t("invalidDates"));
    if (!PLAN_KEY.test(plan)) throw new Error(t("generic"));
    const { error } = await supabase.rpc("admin_grant_plan", {
      p_org: grant.data.organisationId,
      p_plan: plan,
      p_valid_from_date: grant.data.from,
      p_valid_to_date: grant.data.to,
      p_note: grant.data.note,
    });
    if (error) throw new Error(dbMessage(error, t("generic")));
    return t("planGranted");
  });
}

export async function grantModule(_: ActionResult, fd: FormData) {
  return asAdmin(async (supabase, t) => {
    const grant = readGrant(fd);
    const moduleKey = String(fd.get("module") ?? "");
    if (!grant.success) throw new Error(t("invalidDates"));
    if (!MODULE_KEY.test(moduleKey)) throw new Error(t("generic"));
    const { error } = await supabase.rpc("admin_grant_module", {
      p_org: grant.data.organisationId,
      p_module: moduleKey,
      p_valid_from_date: grant.data.from,
      p_valid_to_date: grant.data.to,
      p_note: grant.data.note,
    });
    if (error) throw new Error(dbMessage(error, t("generic")));
    return t("moduleGranted");
  });
}

export async function endGrant(_: ActionResult, fd: FormData) {
  return asAdmin(async (supabase, t) => {
    const id = uuidSchema.safeParse(fd.get("grantId"));
    if (!id.success) throw new Error(t("generic"));
    const { error } = await supabase.rpc("admin_end_grant", { p_grant: id.data });
    if (error) throw new Error(dbMessage(error, t("generic")));
    return t("grantEnded");
  });
}

const planSchema = z.object({
  key: z.string().regex(PLAN_KEY),
  name: z.string().trim().min(1).max(80),
  modules: z.array(z.string().regex(MODULE_KEY)).max(40),
});

export async function savePlan(_: ActionResult, fd: FormData) {
  const tm = await getTranslations("platformAdmin.messages");
  return asAdmin(async (supabase, t) => {
    const plan = planSchema.safeParse({
      key: String(fd.get("key") ?? "")
        .trim()
        .toLowerCase(),
      name: String(fd.get("name") ?? ""),
      modules: fd.getAll("modules").filter((v): v is string => typeof v === "string"),
    });
    if (!plan.success) throw new Error(t("invalidPlan"));
    if (fd.get("create") === "1") {
      // Adding a plan must never overwrite an existing one (that would empty its modules).
      const { data: existing } = await loaded(
        supabase.from("plans").select("key").eq("key", plan.data.key).maybeSingle(),
      );
      if (existing) throw new Error(t("planExists"));
    }
    const { data, error } = await supabase.rpc("admin_save_plan", {
      p_plan: plan.data.key,
      p_name: plan.data.name,
      p_modules: plan.data.modules,
    });
    if (error) throw new Error(dbMessage(error, t("generic")));
    return tm("planSaved", { count: data ?? 0 });
  });
}

export async function setBusinessDemo(_: ActionResult, fd: FormData) {
  return asAdmin(async (supabase, t) => {
    const org = uuidSchema.safeParse(fd.get("organisationId"));
    const action = z.enum(["extend", "end"]).safeParse(fd.get("demoAction"));
    if (!org.success || !action.success) throw new Error(t("generic"));
    const { error } = await supabase.rpc("admin_set_demo", {
      p_org: org.data,
      p_action: action.data,
    });
    if (error) throw new Error(dbMessage(error, t("generic")));
    return action.data === "extend" ? t("demoExtended") : t("demoEnded");
  });
}
