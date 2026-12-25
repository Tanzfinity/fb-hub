"use server";

import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { isPushService } from "@/lib/push-services";
import { getCurrentUser, isTwoStepPending } from "./auth";

const subscriptionSchema = z.object({
  endpoint: z.url().startsWith("https://").max(1000),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{20,200}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/),
  }),
  userAgent: z.string().max(300).optional(),
});

type Result = { ok: true } | { ok: false; error: string };

/** Registers this device for push notifications (signed-in, non-demo users only). */
export async function savePushSubscription(input: unknown): Promise<Result> {
  const t = await getTranslations("push");
  const user = await getCurrentUser();
  if (!user || user.isAnonymous || (await isTwoStepPending()))
    return { ok: false, error: t("errors.signIn") };
  const parsed = subscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: t("errors.generic") };
  // The database checks the same list (private.is_push_service).
  if (!isPushService(parsed.data.endpoint)) return { ok: false, error: t("errors.service") };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: parsed.data.endpoint,
    p_p256dh: parsed.data.keys.p256dh,
    p_auth: parsed.data.keys.auth,
    p_user_agent: parsed.data.userAgent ?? null,
  });
  if (error) return { ok: false, error: t("errors.generic") };
  return { ok: true };
}

/** Stops push notifications to this device. */
export async function removePushSubscription(endpoint: unknown): Promise<Result> {
  const t = await getTranslations("push");
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: t("errors.signIn") };
  const parsed = z.url().max(1000).safeParse(endpoint);
  if (!parsed.success) return { ok: false, error: t("errors.generic") };
  const supabase = await createClient();
  await supabase.from("push_subscriptions").delete().eq("endpoint", parsed.data);
  return { ok: true };
}
