import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSessionClaims, isTwoStepPending, verifyPath } from "@/core/auth";
import { ResetPasswordForm } from "./reset-password-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.reset");
  return { title: t("title") };
}

/**
 * Choosing a new password: after a reset link, or while signed in, when the current password is
 * asked for first. Supabase only changes the password of someone with an authenticator app once
 * they have entered its code, so the code comes first for them.
 */
export default async function ResetPasswordPage() {
  const claims = await getSessionClaims();
  if (await isTwoStepPending()) redirect(verifyPath("/reset-password"));
  return <ResetPasswordForm email={claims && !claims.fromResetLink ? claims.email : null} />;
}
