import type { FieldErrors } from "@/core/schemas";

/** Form state returned to client forms. Messages are translation keys. */
export type AuthFormState = {
  error?: string;
  fieldErrors?: FieldErrors;
  success?: boolean;
  email?: string;
  /** Submitted values echoed back so fields keep their content after an error. Never includes passwords. */
  values?: Record<string, string>;
};

export const text = (v: FormDataEntryValue | null) =>
  typeof v === "string" ? v.slice(0, 254) : "";

type Problem = { code?: string; status?: number; name?: string };

/** The `auth.errors` key for a Supabase Auth error. */
export function mapAuthError({ code, status, name }: Problem): string {
  if (name === "AuthSessionMissingError") return "linkInvalid";
  switch (code) {
    case "invalid_credentials":
      return "invalidCredentials";
    case "email_not_confirmed":
      return "emailNotConfirmed";
    case "user_already_exists":
    case "email_exists":
      return "userExists";
    case "weak_password":
      return "weakPassword";
    case "same_password":
      return "samePassword";
    // Only when the owner switches these rules on in Supabase (docs/SECURITY.md §1at).
    case "current_password_required":
    case "current_password_mismatch":
    case "current_password_invalid":
    case "reauthentication_needed":
      return "resetInstead";
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return "rateLimited";
    default:
      // Log codes only — never emails, passwords or tokens.
      console.error("[auth] unexpected error", { code, status });
      return "generic";
  }
}
