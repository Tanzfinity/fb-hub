"use server";

import type { ActionResult } from "@/core/action-result";
import { runAction, throwDbError } from "@/core/server-action";

export async function markAllNotificationsRead(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: "notifications" }, async ({ ws, supabase, t }) => {
    const { error } = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("organisation_id", ws.organisation.id)
      .eq("recipient_id", ws.user.id)
      .is("read_at", null);
    if (error) await throwDbError(error);
    return { message: t("allRead") };
  });
}
