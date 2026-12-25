"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { safeNextPath } from "@/lib/utils";
import { REMEMBER_COOKIE } from "@/lib/supabase/session-cookie";
import { forgotPasswordSchema, signUpSchema, toFieldErrors } from "@/core/schemas";
import { mapAuthError, text, type AuthFormState } from "./form-state";

// Signing in and changing a password run in the browser: see browser-auth.ts.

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
  if (error) return { error: mapAuthError(error), values };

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
  if (error && mapAuthError(error) === "rateLimited") {
    return { error: "rateLimited", values };
  }

  // Always report success to avoid revealing which emails have accounts.
  return { success: true };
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
