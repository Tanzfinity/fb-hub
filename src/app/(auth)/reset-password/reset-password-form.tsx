"use client";

import { useActionState, useMemo } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/feedback";
import { SubmitButton } from "@/components/forms/submit-button";
import { changePassword } from "../browser-auth";
import type { AuthFormState } from "../form-state";

/** `email`: ask for this person's current password first. Null after a reset link. */
export function ResetPasswordForm({ email }: { email: string | null }) {
  const t = useTranslations("auth");
  const tv = useTranslations("validation");
  const change = useMemo(() => changePassword(email), [email]);
  const [state, action] = useActionState<AuthFormState, FormData>(change, {});

  return (
    <Card>
      <CardHeader>
        <CardTitle
          as="h1"
          className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]"
        >
          {t("reset.title")}
        </CardTitle>
        {email ? <CardDescription>{t("reset.confirmFirst")}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        <form action={action} className="flex flex-col gap-5" noValidate>
          {state.error ? <Alert tone="danger">{t(`errors.${state.error}`)}</Alert> : null}
          {email ? (
            <Field
              id="currentPassword"
              label={t("reset.currentPassword")}
              hint={t("reset.forgottenCurrent")}
              error={state.fieldErrors?.currentPassword && tv(state.fieldErrors.currentPassword)}
            >
              <Input
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
          ) : null}
          <Field
            id="password"
            label={t("reset.newPassword")}
            hint={t("passwordHint")}
            error={state.fieldErrors?.password && tv(state.fieldErrors.password)}
          >
            <Input name="password" type="password" autoComplete="new-password" required />
          </Field>
          <SubmitButton>{t("reset.submit")}</SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}
