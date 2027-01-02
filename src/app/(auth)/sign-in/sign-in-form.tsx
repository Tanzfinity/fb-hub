"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/feedback";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { signIn } from "../browser-auth";
import type { AuthFormState } from "../form-state";

export function SignInForm({
  next,
  linkError,
  fromAccounts,
}: {
  next: string;
  linkError: boolean;
  /** Back from the sign-in page of the accounting software, without a session here any more. */
  fromAccounts: boolean;
}) {
  const t = useTranslations("auth");
  const tv = useTranslations("validation");
  const [state, action] = useActionState<AuthFormState, FormData>(signIn, {});
  const error = state.error ?? (linkError ? "linkInvalid" : undefined);

  return (
    <Card>
      <CardHeader>
        <CardTitle
          as="h1"
          className="text-[30px] leading-tight font-extrabold tracking-[-0.025em] sm:text-4xl"
        >
          {t("signIn.title")}
        </CardTitle>
        <CardDescription className="text-base">{t("signIn.subtitle")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="flex flex-col gap-5" noValidate>
          {error ? (
            <Alert tone="danger">{t(`errors.${error}`)}</Alert>
          ) : fromAccounts ? (
            <Alert tone="info">{t("signIn.fromAccounts")}</Alert>
          ) : null}
          <input type="hidden" name="next" value={next} />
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
          <Field
            id="password"
            label={t("password")}
            error={state.fieldErrors?.password && tv(state.fieldErrors.password)}
          >
            <Input name="password" type="password" autoComplete="current-password" required />
          </Field>
          <div className="flex items-start gap-3">
            <input
              id="remember"
              name="remember"
              type="checkbox"
              className="accent-primary mt-0.5 size-5 shrink-0"
              aria-describedby="remember-hint"
            />
            <div className="flex flex-col gap-0.5 text-sm">
              <label htmlFor="remember" className="font-medium">
                {t("signIn.remember")}
              </label>
              <p id="remember-hint" className="text-muted-foreground">
                {t.rich("signIn.rememberHint", {
                  link: (chunks) => (
                    <Link
                      href="/legal/cookie-notice"
                      className="text-primary underline underline-offset-2"
                    >
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
            </div>
          </div>
          <SubmitButton>{t("signIn.submit")}</SubmitButton>
          {next.startsWith("/invite/") ? null : (
            <>
              <div className="text-muted-foreground flex items-center gap-3 text-sm" aria-hidden>
                <span className="bg-border h-px flex-1" />
                {t("signIn.or")}
                <span className="bg-border h-px flex-1" />
              </div>
              <Button variant="outline" asChild>
                <Link href="/request-access?for=demo">{t("signIn.demo")}</Link>
              </Button>
            </>
          )}
          <div className="flex flex-col gap-2 text-center text-sm">
            <Link href="/forgot-password" className="text-primary hover:underline">
              {t("signIn.forgot")}
            </Link>
            {next.startsWith("/invite/") ? (
              // Invited people create their account here, then accept the invitation.
              <p className="text-muted-foreground">
                {t("signIn.invited")}{" "}
                <Link
                  href={`/sign-up?next=${encodeURIComponent(next)}`}
                  className="text-primary font-medium hover:underline"
                >
                  {t("signIn.createAccount")}
                </Link>
              </p>
            ) : (
              <p className="text-muted-foreground">
                {t("signIn.noAccount")}{" "}
                <Link href="/request-access" className="text-primary font-medium hover:underline">
                  {t("signIn.requestAccess")}
                </Link>
              </p>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
