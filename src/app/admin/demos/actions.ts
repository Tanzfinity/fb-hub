"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { demoLink } from "@/app/demo/open/link";
import type { ActionResult } from "@/core/action-result";
import { requireUser } from "@/core/auth";
import { emailSchema, uuidSchema } from "@/core/schemas";
import { siteOrigin } from "@/lib/site-origin";
import { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

/** Demos are given by platform administrators with two-step sign-in; every function in the database checks it. */
async function change(
  message: string | null,
  fn: (db: Db) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>,
): Promise<ActionResult> {
  const t = await getTranslations("platformAdmin.demos");
  await requireUser("/admin/demos");
  const { data, error } = await fn(await createClient());
  if (error) {
    // Codes only: the message of an unexpected error may name the business.
    if (error.code !== "P0001") console.error("[admin demos]", { code: error.code });
    return {
      status: "error",
      message:
        error.code === "P0001"
          ? error.message
          : t(error.code === "42501" ? "errors.forbidden" : "errors.generic"),
      at: Date.now(),
    };
  }
  revalidatePath("/admin", "layout");
  return {
    status: "success",
    message: message ? t(message as never) : undefined,
    // The address is shown once, here; the database keeps only a hash of its secret.
    link: message ? undefined : demoLink(await siteOrigin(), String(data)),
    at: Date.now(),
  };
}

async function invalid(key: string): Promise<ActionResult> {
  const t = await getTranslations("platformAdmin.demos.errors");
  return { status: "error", message: t(key as never), at: Date.now() };
}

const day = z.iso.date();
const modules = z
  .array(z.string().regex(/^[a-z_]{2,40}$/))
  .min(1)
  .max(60);
const chosen = (fd: FormData) => fd.getAll("modules").filter((v) => typeof v === "string");

const createSchema = z.object({
  id: uuidSchema,
  kind: z.enum(["own", "sample"]),
  business: z.string().trim().min(2).max(120),
  contact: z.string().trim().min(2).max(120),
  email: emailSchema,
  lastDay: day,
  modules,
  request: uuidSchema.nullable(),
});

export async function createDemo(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const d = createSchema.safeParse({
    id: fd.get("clientId"),
    kind: fd.get("kind"),
    business: fd.get("business"),
    contact: fd.get("contact"),
    email: fd.get("email"),
    lastDay: fd.get("lastDay"),
    modules: chosen(fd),
    request: fd.get("request") || null,
  });
  if (!d.success) {
    const field = String(d.error.issues[0]?.path[0]);
    return invalid(["lastDay", "modules"].includes(field) ? field : "details");
  }
  return change(null, async (db) =>
    db.rpc("admin_create_demo", {
      p_id: d.data.id,
      p_kind: d.data.kind,
      p_business: d.data.business,
      p_contact: d.data.contact,
      p_email: d.data.email,
      p_modules: d.data.modules,
      p_last_day: d.data.lastDay,
      p_request: d.data.request,
    }),
  );
}

export async function newDemoLink(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = uuidSchema.safeParse(fd.get("demo"));
  if (!id.success) return invalid("generic");
  return change(null, async (db) => db.rpc("admin_demo_new_link", { p_demo: id.data }));
}

export async function setDemoEnd(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = uuidSchema.safeParse(fd.get("demo"));
  const lastDay = day.safeParse(fd.get("lastDay"));
  if (!id.success) return invalid("generic");
  if (!lastDay.success) return invalid("lastDay");
  return change("done.dates", async (db) =>
    db.rpc("admin_demo_set_end", { p_demo: id.data, p_last_day: lastDay.data }),
  );
}

export async function setDemoModules(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = uuidSchema.safeParse(fd.get("demo"));
  const keys = modules.safeParse(chosen(fd));
  if (!id.success) return invalid("generic");
  if (!keys.success) return invalid("modules");
  return change("done.modules", async (db) =>
    db.rpc("admin_demo_set_modules", { p_demo: id.data, p_modules: keys.data }),
  );
}

export async function endDemo(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = uuidSchema.safeParse(fd.get("demo"));
  if (!id.success) return invalid("generic");
  return change("done.end", async (db) => db.rpc("admin_demo_end", { p_demo: id.data }));
}

export async function keepDemo(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = uuidSchema.safeParse(fd.get("demo"));
  if (!id.success) return invalid("generic");
  return change("done.keep", async (db) => db.rpc("admin_demo_keep", { p_demo: id.data }));
}

export async function retryDemo(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = uuidSchema.safeParse(fd.get("demo"));
  if (!id.success) return invalid("generic");
  return change("done.retry", async (db) => db.rpc("admin_demo_retry", { p_demo: id.data }));
}

export async function demoBought(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = uuidSchema.safeParse(fd.get("demo"));
  if (!id.success) return invalid("generic");
  return change("done.bought", async (db) => db.rpc("admin_demo_bought", { p_demo: id.data }));
}

export async function deleteDemo(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = uuidSchema.safeParse(fd.get("demo"));
  if (!id.success) return invalid("generic");
  return change("done.deleted", async (db) =>
    db.rpc("admin_demo_delete", {
      p_demo: id.data,
      p_confirm: String(fd.get("confirm") ?? "").slice(0, 200),
    }),
  );
}
