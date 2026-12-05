"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { safeNextPath } from "@/lib/utils";
import { REMEMBER_COOKIE } from "@/lib/supabase/session-cookie";
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
  toFieldErrors,
  type FieldErrors,
} from "@/core/schemas";

/** Form state returned to client forms. Messages are translation keys. */
export type AuthFormState = {
  error?: string;
  fieldErrors?: FieldErrors;
  success?: boolean;
  email?: string;
  /** Submitted values echoed back so fields keep their content after an error. Never includes passwords. */
  values?: Record<string, string>;
};

const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.slice(0, 254) : "");

function mapAuthError(code: string | undefined, status?: number): string {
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
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return "rateLimited";
    default:
      // Log codes only — never emails, passwords or tokens.
      console.error("[auth] unexpected error", { code, status });
      return "generic";
  }
}

export async function signIn(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  const values = { email: text(formData.get("email")) };
  if (!parsed.success) return { fieldErrors: toFieldErrors(parsed.error), values };

  // "Keep me signed in": a 30-day sign-in cookie instead of one that ends with the browser.
  const supabase = await createClient({ remember: formData.get("remember") === "on" });
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: mapAuthError(error.code, error.status), values };

  // People with an authenticator app finish signing in with a code.
  const next = safeNextPath(formData.get("next"));
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
    redirect(`/verify?next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}

export async function signUp(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = signUpSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  const values = { fullName: text(formData.get("fullName")), email: text(formData.get("email")) };
  const next = safeNextPath(formData.get("next"), "/onboarding");
  if (!parsed.success) return { fieldErrors: toFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) return { error: mapAuthError(error.code, error.status), values };

  // If email confirmation is disabled on the project, a session exists already.
  if (data.session) redirect(next);

  // Same response whether or not the email is already registered (no account enumeration).
  return { success: true, email: parsed.data.email };
}

export async function requestPasswordReset(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = forgotPasswordSchema.safeParse({ email: formData.get("email") });
  const values = { email: text(formData.get("email")) };
  if (!parsed.success) return { fieldErrors: toFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/confirm?next=/reset-password`,
  });
  if (error && mapAuthError(error.code, error.status) === "rateLimited") {
    return { error: "rateLimited", values };
  }

  // Always report success to avoid revealing which emails have accounts.
  return { success: true };
}

export async function updatePassword(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = resetPasswordSchema.safeParse({ password: formData.get("password") });
  if (!parsed.success) return { fieldErrors: toFieldErrors(parsed.error) };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "linkInvalid" };

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { error: mapAuthError(error.code, error.status) };

  redirect("/app");
}

export async function signOut(formData?: FormData): Promise<void> {
  const supabase = await createClient();
  // This device's push subscription (sent by SignOutForm) stops with the session.
  const endpoint = z.url().max(1000).safeParse(formData?.get("pushEndpoint"));
  if (endpoint.success) {
    await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint.data);
  }
  await supabase.auth.signOut();
  (await cookies()).delete(REMEMBER_COOKIE);
  redirect("/sign-in");
}
