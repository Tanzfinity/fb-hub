"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { MailCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { SubmitButton } from "@/components/forms/submit-button";
import { signUp } from "../actions";
import type { AuthFormState } from "../form-state";

export function SignUpForm({ next, email }: { next: string; email: string }) {
  const t = useTranslations("auth");
  const tv = useTranslations("validation");
  const [state, action] = useActionState<AuthFormState, FormData>(signUp, {});

  if (state.success) {
    return (
      <Card>
        <EmptyState
          icon={MailCheck}
          title={t("signUp.checkEmailTitle")}
          body={t("signUp.checkEmailBody", { email: state.email ?? "" })}
        />
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle
          as="h1"
          className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]"
        >
          {t("signUp.title")}
        </CardTitle>
        <CardDescription>{t("signUp.subtitle")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="flex flex-col gap-5" noValidate>
          {state.error ? <Alert tone="danger">{t(`errors.${state.error}`)}</Alert> : null}
          <input type="hidden" name="next" value={next} />
          <Field
            id="fullName"
            label={t("fullName")}
            error={state.fieldErrors?.fullName && tv(state.fieldErrors.fullName)}
          >
            <Input
              name="fullName"
              defaultValue={state.values?.fullName}
              autoComplete="name"
              required
              maxLength={120}
            />
          </Field>
          <Field
            id="email"
            label={t("email")}
            error={state.fieldErrors?.email && tv(state.fieldErrors.email)}
          >
            <Input
              name="email"
              defaultValue={state.values?.email ?? email}
              type="email"
              autoComplete="email"
              inputMode="email"
              required
            />
          </Field>
          <Field
            id="password"
            label={t("password")}
            hint={t("passwordHint")}
            error={state.fieldErrors?.password && tv(state.fieldErrors.password)}
          >
            <Input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
            />
          </Field>
          <SubmitButton>{t("signUp.submit")}</SubmitButton>
          <p className="text-muted-foreground text-center text-xs">{t("signUp.terms")}</p>
          <p className="text-muted-foreground text-center text-sm">
            {t("signUp.haveAccount")}{" "}
            <Link
              href={`/sign-in?next=${encodeURIComponent(next)}`}
              className="text-primary font-medium hover:underline"
            >
              {t("signUp.signIn")}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
