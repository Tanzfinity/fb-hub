"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Send } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { SubmitButton } from "@/components/forms/submit-button";
import { requestAccess, type RequestAccessState } from "./actions";

export function RequestAccessForm() {
  const t = useTranslations("access.request");
  const [state, action] = useActionState<RequestAccessState, FormData>(requestAccess, {});

  if (state.status === "sent") {
    return (
      <Card>
        <EmptyState
          icon={Send}
          title={t("sentTitle")}
          body={t("sentBody")}
          action={
            <Link href="/demo" className="text-primary font-semibold hover:underline">
              {t("tryDemo")}
            </Link>
          }
        />
      </Card>
    );
  }

  const v = state.values ?? {};
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl font-extrabold">{t("title")}</CardTitle>
        <CardDescription>{t("subtitle")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="flex flex-col gap-5">
          {state.error ? <Alert tone="danger">{t(`errors.${state.error}`)}</Alert> : null}
          <Field id="ra-business" label={t("businessName")}>
            <Input
              name="businessName"
              required
              minLength={2}
              maxLength={120}
              defaultValue={v.businessName}
              autoComplete="organization"
            />
          </Field>
          <Field id="ra-contact" label={t("contactName")}>
            <Input
              name="contactName"
              required
              minLength={2}
              maxLength={120}
              defaultValue={v.contactName}
              autoComplete="name"
            />
          </Field>
          <Field id="ra-email" label={t("email")}>
            <Input
              name="email"
              type="email"
              required
              maxLength={254}
              defaultValue={v.email}
              autoComplete="email"
            />
          </Field>
          <Field id="ra-phone" label={t("phone")} optionalLabel={t("optional")}>
            <Input
              name="phone"
              type="tel"
              maxLength={30}
              defaultValue={v.phone}
              autoComplete="tel"
            />
          </Field>
          <Field
            id="ra-message"
            label={t("message")}
            optionalLabel={t("optional")}
            hint={t("messageHint")}
          >
            <Textarea name="message" maxLength={1000} defaultValue={v.message} />
          </Field>
          <div aria-hidden className="hidden">
            <label htmlFor="ra-website">Website</label>
            <input id="ra-website" name="website" tabIndex={-1} autoComplete="off" />
          </div>
          <SubmitButton className="w-full">{t("submit")}</SubmitButton>
          <p className="text-muted-foreground text-center text-sm">
            {t("haveAccount")}{" "}
            <Link href="/sign-in" className="text-primary font-semibold hover:underline">
              {t("signIn")}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
