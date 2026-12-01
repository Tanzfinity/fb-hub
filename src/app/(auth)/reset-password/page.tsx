"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/feedback";
import { SubmitButton } from "@/components/forms/submit-button";
import { updatePassword, type AuthFormState } from "../actions";

export default function ResetPasswordPage() {
  const t = useTranslations("auth");
  const tv = useTranslations("validation");
  const [state, action] = useActionState<AuthFormState, FormData>(updatePassword, {});

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-display text-2xl font-semibold">{t("reset.title")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="flex flex-col gap-5" noValidate>
          {state.error ? <Alert tone="danger">{t(`errors.${state.error}`)}</Alert> : null}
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
