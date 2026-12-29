"use server";

import type { ActionResult } from "@/core/action-result";
import { invalidInput, runAction, throwDbError } from "@/core/server-action";
import { parseWindow } from "./notice";
import { loaded } from "@/lib/supabase/loaded";

/**
 * The business's shift notice window (organisation-wide, like the other rota settings:
 * rota.manage with access to every property). A planning setting, not the legal rule.
 */
export async function saveNoticeWindow(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    {
      namespace: "shiftNotice",
      module: "rota",
      permissions: ["rota.manage", "locations.access_all"],
    },
    async ({ ws, supabase, t }) => {
      const hours = parseWindow(fd.get("windowHours"));
      if (hours === null) return invalidInput();
      const { data: existing } = await loaded(
        supabase
          .from("rota_settings")
          .select("organisation_id")
          .eq("organisation_id", ws.organisation.id)
          .maybeSingle(),
      );
      const { error } = existing
        ? await supabase
            .from("rota_settings")
            .update({ notice_window_hours: hours })
            .eq("organisation_id", ws.organisation.id)
        : await supabase
            .from("rota_settings")
            .insert({ organisation_id: ws.organisation.id, notice_window_hours: hours });
      if (error) await throwDbError(error);
      return { message: t("windowSaved") };
    },
  );
}
