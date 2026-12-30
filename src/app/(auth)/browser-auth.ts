"use client";

import { resetPasswordSchema, signInSchema, toFieldErrors } from "@/core/schemas";
import { checkPassword } from "@/lib/supabase/check-password";
import { createClient, rememberSignIn } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/utils";
import { mapAuthError, text, type AuthFormState } from "./form-state";

/**
 * Signing in and changing a password go from the visitor's browser straight to Supabase Auth, not
 * through our server. Supabase limits these requests by the address they come from; sent by the
 * server, every customer shared one address, and one person's wrong guesses could stop everyone
 * signing in. Nothing is trusted here: the server reads the signed session afterwards.
 */
type Go = (path: string) => Promise<void>;

/** A full page load, so nothing fetched while signed out is reused. The button stays busy meanwhile. */
const load: Go = async (path) => {
  window.location.assign(path);
  await new Promise((done) => setTimeout(done, 10_000));
};

export async function signInWith(formData: FormData, go: Go): Promise<AuthFormState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  const values = { email: text(formData.get("email")) };
  if (!parsed.success) return { fieldErrors: toFieldErrors(parsed.error), values };

  // "Keep me signed in": a 30-day sign-in cookie instead of one that ends with the browser.
  rememberSignIn(formData.get("remember") === "on");
  const supabase = createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    rememberSignIn(false);
    return { error: mapAuthError(error), values };
  }

  // People with an authenticator app finish signing in with a code. The server insists on it too.
  const next = safeNextPath(formData.get("next"));
  const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const hasApp = level?.nextLevel === "aal2" && level.currentLevel !== "aal2";
  // Not somebody who only uses demos: an app that a visitor added must not lock the others out.
  // Without an answer the code is asked for.
  const owesCode = hasApp && (await supabase.rpc("my_two_step_pending")).data !== false;
  await go(owesCode ? `/verify?next=${encodeURIComponent(next)}` : next);
  return { values };
}

export const signIn = (_: AuthFormState, formData: FormData) => signInWith(formData, load);

/** `email` is the person whose current password is asked for; null after a reset link. */
export async function changePasswordWith(
  formData: FormData,
  email: string | null,
  go: Go,
): Promise<AuthFormState> {
  const parsed = resetPasswordSchema.safeParse({ password: formData.get("password") });
  const current = formData.get("currentPassword");
  const missing = email !== null && !(typeof current === "string" && current);
  if (!parsed.success || missing) {
    return {
      fieldErrors: {
        ...(parsed.success ? {} : toFieldErrors(parsed.error)),
        ...(missing ? { currentPassword: "required" } : {}),
      },
    };
  }
  if (email !== null) {
    const problem = await checkPassword(email, String(current));
    if (problem?.code === "invalid_credentials")
      return { fieldErrors: { currentPassword: "wrongPassword" } };
    if (problem) return { error: mapAuthError(problem) };
  }
  const { error } = await createClient().auth.updateUser({
    password: parsed.data.password,
    ...(email === null ? {} : { current_password: String(current) }),
  });
  if (error) return { error: mapAuthError(error) };
  await go("/app");
  return {};
}

export const changePassword = (email: string | null) => (_: AuthFormState, formData: FormData) =>
  changePasswordWith(formData, email, load);
