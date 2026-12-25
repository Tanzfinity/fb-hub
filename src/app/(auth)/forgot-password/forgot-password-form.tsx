"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/feedback";
import { SubmitButton } from "@/components/forms/submit-button";
import { requestPasswordReset } from "../actions";
import type { AuthFormState } from "../form-state";

export function ForgotPasswordForm() {
  const t = useTranslations("auth");
  const tv = useTranslations("validation");
  const [state, action] = useActionState<AuthFormState, FormData>(requestPasswordReset, {});

  return (
    <Card>
      <CardHeader>
        <CardTitle
          as="h1"
          className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]"
        >
          {t("forgot.title")}
        </CardTitle>
        <CardDescription>{t("forgot.subtitle")}</CardDescription>
      </CardHeader>
      <CardContent>
        {state.success ? (
          <Alert tone="success">{t("forgot.sent")}</Alert>
        ) : (
          <form action={action} className="flex flex-col gap-5" noValidate>
            {state.error ? <Alert tone="danger">{t(`errors.${state.error}`)}</Alert> : null}
            <Field
              id="email"
              label={t("email")}
              error={state.fieldErrors?.email && tv(state.fieldErrors.email)}
            >
              <Input
                name="email"
                defaultValue={state.values?.email}
                type="email"
                autoComplete="email"
                inputMode="email"
                required
              />
            </Field>
            <SubmitButton>{t("forgot.submit")}</SubmitButton>
          </form>
        )}
        <p className="mt-5 text-center text-sm">
          <Link href="/sign-in" className="text-primary hover:underline">
            {t("forgot.backToSignIn")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
