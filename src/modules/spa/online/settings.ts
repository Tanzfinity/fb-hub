import { z } from "zod";

const checkbox = z.preprocess((v) => v === "on" || v === "1" || v === "true", z.boolean());
const text = (max: number) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() : ""), z.string().max(max));

/** The set-up form. The database checks every value again. */
export const onlineSettingsSchema = z.object({
  locationId: z.uuid(),
  enabled: checkbox,
  slug: text(48).pipe(
    z
      .string()
      .toLowerCase()
      .regex(/^(?:[a-z0-9][a-z0-9-]{1,46}[a-z0-9])?$/)
      .refine((s) => s !== "manage"),
  ),
  phone: text(30).pipe(z.string().regex(/^(?:[0-9+() ]{5,30})?$/)),
  privacyUrl: text(300).pipe(z.string().regex(/^(?:https:\/\/[^\s/?#@]+\.[^\s@]+)?$/)),
  daysAhead: z.coerce.number().int().min(1).max(180),
  minNoticeHours: z.coerce.number().int().min(0).max(72),
  cancelHours: z.coerce.number().int().min(0).max(168),
  dailyLimit: z.coerce.number().int().min(1).max(200),
  autoConfirm: checkbox,
  policy: text(2000),
  useAccent: checkbox,
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  theme: z.enum(["light", "dark"]),
});
export const ONLINE_FIELDS = Object.keys(onlineSettingsSchema.shape);
export type OnlineField = keyof z.infer<typeof onlineSettingsSchema>;
