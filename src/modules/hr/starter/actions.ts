"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import type { Translate } from "@/core/server-action";
import {
  CHECK_METHODS,
  STAFF_DOC_EXTENSIONS,
  STAFF_DOC_LINK_SECONDS,
  STAFF_DOCS_BUCKET,
} from "../documents/constants";

/**
 * A new starter's papers for the right-to-work check. The person sends them; only somebody with HR
 * access (two-step sign-in, checked by the database) opens them and records the check.
 */
const MINE = { namespace: "hr.starter", module: "hr_pay" as const };
const HR = { ...MINE, permissions: ["hr.view" as const] };

async function fail(error: PostgrestError, t: Translate): Promise<never> {
  if (error.code === "P0002") throw new ActionError(t("gone"));
  return throwDbError(error);
}

/** Makes the place for one file; the browser then sends it straight to the private store. */
export async function startPaper(orgSlug: string, type: string) {
  return runAction({ orgSlug }, { ...MINE, revalidate: false }, async ({ ws, supabase, t }) => {
    const ext = STAFF_DOC_EXTENSIONS[type];
    if (!ext) throw new ActionError(t("send.type"));
    const { data, error } = await supabase.rpc("hr_starter_paper_start", {
      p_org: ws.organisation.id,
      p_ext: ext,
    });
    if (error) await fail(error, t);
    return { message: "", data };
  });
}

export async function paperSent(orgSlug: string, id: string) {
  return runAction({ orgSlug }, MINE, async ({ supabase, t }) => {
    if (!z.uuid().safeParse(id).success) return invalidInput();
    const { error } = await supabase.rpc("hr_starter_paper_sent", { p_id: id });
    if (error) await fail(error, t);
    return { message: t("send.sent") };
  });
}

export async function openPaper(orgSlug: string, id: string) {
  return runAction({ orgSlug }, { ...HR, revalidate: false }, async ({ ws, supabase, t }) => {
    if (!z.uuid().safeParse(id).success) return invalidInput();
    const { data: path, error } = await supabase.rpc("hr_open_starter_paper", { p_id: id });
    if (error) await fail(error, t);
    if (typeof path !== "string" || !path.startsWith(`${ws.organisation.id}/`))
      return invalidInput();
    const { data, error: signError } = await supabase.storage
      .from(STAFF_DOCS_BUCKET)
      .createSignedUrl(path, STAFF_DOC_LINK_SECONDS, { download: true });
    if (signError || !data?.signedUrl) throw new ActionError(t("send.notOpened"));
    return { message: "", value: data.signedUrl };
  });
}

const date = z.union([z.literal(""), z.iso.date()]);
export async function checkPaper(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ supabase, t }) => {
    const text = (name: string) => String(fd.get(name) ?? "");
    const id = z.uuid().safeParse(fd.get("paperId"));
    if (!id.success) return invalidInput();
    if (fd.get("again") === "yes") {
      const { error } = await supabase.rpc("hr_check_starter_paper", {
        p_id: id.data,
        p_ok: false,
      });
      if (error) await fail(error, t);
      return { message: t("box.askedAgain") };
    }
    const parsed = z
      .object({
        title: z.string().trim().min(2).max(120),
        on: z.iso.date(),
        method: z.enum(CHECK_METHODS),
        until: date,
      })
      .safeParse({
        title: text("title"),
        on: text("on"),
        method: text("method"),
        until: text("until"),
      });
    if (!parsed.success) throw new ActionError(t("box.fill"));
    const { error } = await supabase.rpc("hr_check_starter_paper", {
      p_id: id.data,
      p_ok: true,
      p_title: parsed.data.title,
      p_checked_on: parsed.data.on,
      p_method: parsed.data.method,
      p_again_on: parsed.data.until || null,
    });
    if (error) await fail(error, t);
    return { message: t("box.recorded") };
  });
}
