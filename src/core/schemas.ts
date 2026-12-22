import { z } from "zod";
import { BUSINESS_TYPES } from "./modules";

// Error messages are translation keys under `validation.*`.

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "required")
  .max(254, "email")
  .pipe(z.email("email"));

export const passwordSchema = z
  .string()
  .min(10, "passwordLength")
  .max(128, "passwordLength")
  .regex(/[A-Za-z]/, "passwordComplexity")
  .regex(/[0-9]/, "passwordComplexity");

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "required").max(128),
});

export const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "nameLength").max(120, "nameLength"),
  email: emailSchema,
  password: passwordSchema,
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({ password: passwordSchema });

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;

export const createOrganisationSchema = z.object({
  name: z.string().trim().min(2, "nameLength").max(120, "nameLength"),
  slug: z.string().trim().toLowerCase().regex(SLUG_PATTERN, "slugFormat"),
  businessTypes: z.array(z.enum(BUSINESS_TYPES)).max(BUSINESS_TYPES.length).default([]),
  firstLocationName: z.string().trim().max(120, "nameLength").optional().default(""),
});

/** The "I agree to the terms" box when creating a workspace, or accepting the AUP. */
export const acceptTermsSchema = z.object({
  acceptTerms: z.literal("on", "termsRequired"),
});

export type FieldErrors = Partial<Record<string, string>>;

/** Flattens a Zod error into { field: firstMessageKey }. */
export function toFieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Phase 2 — settings
// ---------------------------------------------------------------------------

export const uuidSchema = z.uuid();

export const organisationProfileSchema = z.object({
  name: z.string().trim().min(2, "nameLength").max(120, "nameLength"),
  businessTypes: z.array(z.enum(BUSINESS_TYPES)).max(BUSINESS_TYPES.length).default([]),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, "tooLong")
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const locationSchema = z.object({
  name: z.string().trim().min(1, "required").max(120, "tooLong"),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  town: optionalText(100),
  postcode: optionalText(10),
  phone: optionalText(30),
  nation: z.enum(["england", "wales", "scotland", "northern_ireland"]).nullable().optional(),
});

export const DEPARTMENT_KINDS = [
  "kitchen",
  "foh",
  "bar",
  "housekeeping",
  "reception",
  "events",
  "maintenance",
  "management",
  "other",
] as const;

export const departmentSchema = z.object({
  name: z.string().trim().min(1, "required").max(80, "tooLong"),
  kind: z.enum(DEPARTMENT_KINDS).default("other"),
});

export const outletSchema = z.object({
  name: z.string().trim().min(1, "required").max(80, "tooLong"),
});

export const inviteSchema = z.object({
  email: emailSchema,
  roleId: uuidSchema,
  locationId: z
    .union([uuidSchema, z.literal("")])
    .optional()
    .transform((v) => (v ? v : null)),
});

export const roleSchema = z.object({
  name: z.string().trim().min(2, "nameLength").max(60, "tooLong"),
  description: optionalText(300),
});

/** A job position (Waiter, Head Chef, ...): what someone does, separate from their role. */
export const jobPositionSchema = z.object({
  name: z.string().trim().min(1, "required").max(80, "tooLong"),
  departmentKind: z
    .union([z.enum(DEPARTMENT_KINDS), z.literal("")])
    .optional()
    .transform((v) => (v ? v : null)),
});
