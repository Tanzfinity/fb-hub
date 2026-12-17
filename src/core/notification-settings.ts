import { z } from "zod";

/**
 * Areas a person can turn phone notifications off for (Phase A5). Must match the check on
 * `member_notification_settings.push_off` and `private.notification_area()`. In-app
 * notifications are always kept, and urgent safety kinds always push.
 */
export const NOTIFICATION_AREAS = [
  "rota",
  "operations",
  "safety",
  "maintenance",
  "events",
  "stock",
  "people",
  "general",
] as const;
export type NotificationArea = (typeof NOTIFICATION_AREAS)[number];

const time = z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]);
const quietHours = z
  .object({ from: time, to: time })
  .refine((q) => (q.from === "") === (q.to === "") && (q.from === "" || q.from !== q.to));

export type NotificationSettings = {
  pushOff: NotificationArea[];
  quietFrom: string | null;
  quietTo: string | null;
};

/** Reads the Me form: a ticked `push_<area>` box means that area pushes. */
export function parseNotificationSettings(
  input: Record<string, unknown>,
): { ok: true; value: NotificationSettings } | { ok: false } {
  const quiet = quietHours.safeParse({ from: input.quiet_from ?? "", to: input.quiet_to ?? "" });
  if (!quiet.success) return { ok: false };
  return {
    ok: true,
    value: {
      pushOff: NOTIFICATION_AREAS.filter((a) => input[`push_${a}`] !== "on"),
      quietFrom: quiet.data.from || null,
      quietTo: quiet.data.to || null,
    },
  };
}
