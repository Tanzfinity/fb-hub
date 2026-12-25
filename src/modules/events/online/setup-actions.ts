"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { accentIsReadable } from "@/core/visitor/accent";
import { sitesFromText } from "@/core/visitor/sites";
import { ONLINE_FIELDS, onlineEnquirySettingsSchema } from "./schemas";

const manage = () => ({
  namespace: "events.online",
  module: "events" as const,
  permissions: ["events.manage" as const],
});

async function refused(error: PostgrestError, taken: string): Promise<never> {
  if (error.code === "23505") throw new ActionError(taken);
  // the database's own plain-English reason
  if (error.code === "22023" || error.code === "42501") throw new ActionError(error.message);
  return throwDbError(error);
}

export async function saveOnlineAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(), async ({ ws, supabase, t }) => {
    const parsed = onlineEnquirySettingsSchema.safeParse(
      Object.fromEntries(ONLINE_FIELDS.map((n) => [n, fd.get(n) ?? undefined])),
    );
    if (!parsed.success) {
      const field = String(parsed.error.issues[0]?.path[0]);
      if (["slug", "phone", "privacyUrl"].includes(field)) {
        throw new ActionError(t(`errors.${field as "slug" | "phone" | "privacyUrl"}`));
      }
      return invalidInput();
    }
    const d = parsed.data;
    if (d.useAccent && !accentIsReadable(d.accent)) throw new ActionError(t("errors.accent"));
    const { error } = await supabase.rpc("ev_save_online", {
      p_org: ws.organisation.id,
      p_location: d.locationId,
      p_payload: {
        enabled: d.enabled,
        slug: d.slug,
        phone: d.phone,
        privacy_url: d.privacyUrl,
        intro: d.intro,
        daily_limit: d.dailyLimit,
        retention_months: d.retentionMonths,
        accent: d.useAccent ? d.accent : "",
        theme: d.theme,
      },
    });
    if (error) return refused(error, t("errors.taken"));
    return { message: t(d.enabled ? "savedOn" : "savedOff") };
  });
}

export async function saveOnlineSitesAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage(), async ({ ws, supabase, t }) => {
    const location = z.uuid().safeParse(fd.get("locationId"));
    if (!location.success) return invalidInput();
    const { origins, bad } = sitesFromText(
      String(fd.get("sites") ?? "").slice(0, 4000),
      fd.get("pairs") === "on",
    );
    if (bad.length) throw new ActionError(t("errors.site", { site: bad[0].slice(0, 80) }));
    if (origins.length > 10) throw new ActionError(t("errors.tooManySites"));
    const { error } = await supabase.rpc("ev_save_online_sites", {
      p_org: ws.organisation.id,
      p_location: location.data,
      p_origins: origins,
    });
    if (error) return refused(error, t("errors.taken"));
    return { message: t("sitesSaved") };
  });
}
