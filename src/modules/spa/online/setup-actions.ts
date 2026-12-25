"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { accentIsReadable } from "@/core/visitor/accent";
import { sitesFromText } from "@/core/visitor/sites";
import { ONLINE_FIELDS, onlineSettingsSchema } from "./settings";

const manage = { namespace: "spa.online", module: "spa", permissions: ["spa.manage"] } as const;

async function refused(error: PostgrestError, taken: string): Promise<never> {
  if (error.code === "23505") throw new ActionError(taken);
  // the database's own plain-English reason
  if (error.code === "22023") throw new ActionError(error.message);
  return throwDbError(error);
}

export async function saveOnlineAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...manage, permissions: [...manage.permissions] },
    async ({ ws, supabase, t }) => {
      const parsed = onlineSettingsSchema.safeParse(
        Object.fromEntries(ONLINE_FIELDS.map((n) => [n, fd.get(n) ?? undefined])),
      );
      if (!parsed.success) {
        const field = String(parsed.error.issues[0]?.path[0]);
        if (["slug", "phone", "privacyUrl", "policy"].includes(field)) {
          throw new ActionError(t(`errors.${field as "slug" | "phone" | "privacyUrl" | "policy"}`));
        }
        return invalidInput();
      }
      const d = parsed.data;
      if (d.useAccent && !accentIsReadable(d.accent)) throw new ActionError(t("errors.accent"));
      const { error } = await supabase.rpc("spa_save_online", {
        p_org: ws.organisation.id,
        p_location: d.locationId,
        p_payload: {
          enabled: d.enabled,
          slug: d.slug,
          privacy_url: d.privacyUrl,
          phone: d.phone,
          days_ahead: d.daysAhead,
          min_notice_hours: d.minNoticeHours,
          cancel_hours: d.cancelHours,
          auto_confirm: d.autoConfirm,
          daily_limit: d.dailyLimit,
          policy_text: d.policy,
          accent: d.useAccent ? d.accent : "",
          theme: d.theme,
        },
      });
      if (error) return refused(error, t("errors.taken"));
      return { message: t(d.enabled ? "savedOn" : "savedOff") };
    },
  );
}

export async function saveOnlineSitesAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...manage, permissions: [...manage.permissions] },
    async ({ ws, supabase, t }) => {
      const location = z.uuid().safeParse(fd.get("locationId"));
      if (!location.success) return invalidInput();
      const { origins, bad } = sitesFromText(
        String(fd.get("sites") ?? "").slice(0, 4000),
        fd.get("pairs") === "on",
      );
      if (bad.length) throw new ActionError(t("errors.site", { site: bad[0].slice(0, 80) }));
      if (origins.length > 10) throw new ActionError(t("errors.tooManySites"));
      const { error } = await supabase.rpc("spa_save_online_sites", {
        p_org: ws.organisation.id,
        p_location: location.data,
        p_origins: origins,
      });
      if (error) return refused(error, t("errors.taken"));
      return { message: t("sitesSaved") };
    },
  );
}
