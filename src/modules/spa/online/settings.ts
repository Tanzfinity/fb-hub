import { z } from "zod";
import {
  checkbox,
  lookFields,
  pageName,
  privacyLink,
  shownPhone,
  typed,
} from "@/core/visitor/schemas";

/** The set-up form. The database checks every value again. */
export const onlineSettingsSchema = z.object({
  locationId: z.uuid(),
  enabled: checkbox,
  // /book/manage is the page where a guest opens a booking
  slug: pageName.refine((s) => s !== "manage"),
  phone: shownPhone,
  privacyUrl: privacyLink,
  daysAhead: z.coerce.number().int().min(1).max(180),
  minNoticeHours: z.coerce.number().int().min(0).max(72),
  cancelHours: z.coerce.number().int().min(0).max(168),
  dailyLimit: z.coerce.number().int().min(1).max(200),
  autoConfirm: checkbox,
  policy: typed(2000),
  ...lookFields,
});
export const ONLINE_FIELDS = Object.keys(onlineSettingsSchema.shape);
export type OnlineField = keyof z.infer<typeof onlineSettingsSchema>;
