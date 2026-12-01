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
