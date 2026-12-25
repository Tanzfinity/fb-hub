"use server";

import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/core/action-result";
import { isTwoStepPending, verifyPath } from "@/core/auth";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export async function acceptInvitation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const t = await getTranslations("invite");
  const token = String(fd.get("token") ?? "");
  if (!TOKEN_PATTERN.test(token)) return { status: "error", message: t("invalid"), at: Date.now() };
  if (await isTwoStepPending()) redirect(verifyPath(`/invite/${token}`));

  const supabase = await createClient();
  const { data: slug, error } = await supabase.rpc("accept_invitation", { p_token: token });
  if (error || !slug) {
    // Messages raised by accept_invitation() are written for end users.
    const known = ["22023", "42501", "28000"];
    return {
      status: "error",
      message: error && known.includes(error.code) ? error.message : t("failed"),
      at: Date.now(),
    };
  }
  redirect(`/app/${slug}`);
}
