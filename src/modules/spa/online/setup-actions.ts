"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { publicEnv } from "@/lib/env";
import { siteOrigin } from "@/lib/site-origin";
import { accentIsReadable } from "./accent";
import { sitesFromText } from "./embed";
import { isStripePage, ONLINE_FIELDS, onlineSettingsSchema, paySettingsSchema } from "./settings";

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

export async function savePayAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...manage, permissions: [...manage.permissions] },
    async ({ ws, supabase, t }) => {
      const parsed = paySettingsSchema.safeParse(Object.fromEntries(fd));
      if (!parsed.success) {
        const field = String(parsed.error.issues[0]?.path[0]);
        if (field.endsWith("Percent")) throw new ActionError(t("pay.errors.percent"));
        return invalidInput();
      }
      const d = parsed.data;
      const { error } = await supabase.rpc("spa_save_pay", {
        p_org: ws.organisation.id,
        p_location: d.locationId,
        p_mode: d.mode,
        p_deposit_percent: d.depositPercent,
        p_fee_percent: d.feePercent,
      });
      if (error) return refused(error, t("pay.unavailable"));
      return { message: t("pay.saved") };
    },
  );
}

/** Opens Stripe's sign-up page. The spa-pay Edge Function makes it; the ticket proves who asked. */
export async function connectStripeAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...manage, permissions: [...manage.permissions] },
    async ({ ws, supabase, t, base }) => {
      const location = z.uuid().safeParse(fd.get("locationId"));
      if (!location.success) return invalidInput();
      const { data: ticket, error } = await supabase.rpc("spa_pay_connect_begin", {
        p_org: ws.organisation.id,
        p_location: location.data,
      });
      if (error) return throwDbError(error);
      const answer = await fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/spa-pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "connect",
          ticket,
          back: `${await siteOrigin()}${base}/spa/setup/online`,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(40_000),
      })
        .then(async (res) =>
          res.ok ? ((await res.json()) as { url?: string; ready?: true }) : null,
        )
        .catch(() => null);
      if (answer?.ready) return { message: t("pay.ready") };
      if (!isStripePage(answer?.url)) throw new ActionError(t("pay.unavailable"));
      redirect(answer.url);
    },
  );
}
