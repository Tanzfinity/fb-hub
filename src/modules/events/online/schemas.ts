import { z } from "zod";
import { addDays } from "@/core/time";
import {
  checkbox,
  guestSchema,
  lookFields,
  pageName,
  privacyLink,
  proofSchema,
  shownPhone,
  slugSchema,
  typed,
} from "@/core/visitor/schemas";
import { EVENT_TYPES } from "../constants";
import type { EnquiryError, EnquiryField, EnquiryValues } from "./types";

export const DAYS_AHEAD = 1096;

/** The same rules as ev_public_enquire, so a mistake is shown beside its field. */
const enquirySchema = guestSchema.extend({
  // as the booking form, so that an enquiry can always become a booking
  email: z.string().trim().max(200).pipe(z.email()),
  eventType: z.enum(EVENT_TYPES),
  wantedOn: z.iso.date(),
  flexible: z.boolean(),
  startTime: z.string().regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d)?$/),
  guests: z
    .string()
    .trim()
    .regex(/^\d{1,5}$/)
    .transform(Number)
    .refine((n) => n >= 1 && n <= 10000),
  company: z.string().trim().max(120),
  message: z.string().trim().max(1500),
});
export const enquireSchema = enquirySchema.extend({ slug: slugSchema, ...proofSchema.shape });

/** Which fields need another look, in the order they are on the form. */
export function enquiryErrors(values: EnquiryValues, today: string): EnquiryField[] {
  const parsed = enquirySchema.safeParse(values);
  const bad = new Set(parsed.success ? [] : parsed.error.issues.map((i) => String(i.path[0])));
  if (values.wantedOn < today || values.wantedOn > addDays(today, DAYS_AHEAD)) bad.add("wantedOn");
  return (Object.keys(values) as (keyof EnquiryValues)[]).filter((k): k is EnquiryField =>
    bad.has(k),
  );
}

/** The database's error codes in the words the screen uses. */
export function errorFrom(error: { code?: string; message?: string }): EnquiryError {
  switch (error.code) {
    case "EV404":
      return "closed";
    case "EV429":
      return "busy";
    case "22023":
      return error.message?.includes("form check") ? "check" : "invalid";
    default:
      return "generic";
  }
}

/** The set-up form. The database checks every value again. */
export const onlineEnquirySettingsSchema = z.object({
  locationId: z.uuid(),
  enabled: checkbox,
  slug: pageName,
  phone: shownPhone,
  privacyUrl: privacyLink,
  intro: typed(1000),
  dailyLimit: z.coerce.number().int().min(1).max(200),
  retentionMonths: z.coerce.number().int().min(3).max(36),
  ...lookFields,
});
export const ONLINE_FIELDS = Object.keys(onlineEnquirySettingsSchema.shape);
