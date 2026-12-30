"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { SubmitButton } from "@/components/forms/submit-button";
import { solveChallenge, type AccessChallenge } from "@/lib/proof-of-work";
import { requestAccess, type RequestAccessState } from "./actions";

export function RequestAccessForm({
  challenge: first,
  idPrefix = "ra",
  demo = false,
}: {
  challenge: AccessChallenge | null;
  /** Prefix for every field id, so two forms can share a page. */
  idPrefix?: string;
  /** Sent here by a "Request a demo" button: the same form, already saying so. */
  demo?: boolean;
}) {
  const t = useTranslations("access.request");
  const { state, formAction: action, formRef } = useKeptForm<RequestAccessState>(requestAccess, {});
  // The server sends a new challenge when the last one expired or was refused.
  const challenge = state.challenge ?? first;
  const [solved, setSolved] = useState<{ challenge: string; solution: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!challenge) return;
    const ctrl = new AbortController();
    solveChallenge(challenge, ctrl.signal)
      .then((solution) => {
        if (solution) setSolved({ challenge: challenge.challenge, solution });
        else if (!ctrl.signal.aborted) setFailed(true);
      })
      .catch(() => setFailed(true));
    return () => ctrl.abort();
  }, [challenge]);

  const ready = !!challenge && solved?.challenge === challenge.challenge;

  if (state.status === "sent") {
    return (
      <Card>
        <EmptyState icon={Send} title={t("sentTitle")} body={t("sentBody")} />
      </Card>
    );
  }

  const v = state.values ?? {};
  return (
    <Card>
      <CardHeader>
        <CardTitle
          as="h1"
          className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]"
        >
          {t(demo ? "demoTitle" : "title")}
        </CardTitle>
        <CardDescription>{t(demo ? "demoSubtitle" : "subtitle")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={formRef} action={action} className="flex flex-col gap-5">
          {state.error ? <Alert tone="danger">{t(`errors.${state.error}`)}</Alert> : null}
          <Field id={`${idPrefix}-business`} label={t("businessName")}>
            <Input
              name="businessName"
              required
              minLength={2}
              maxLength={120}
              defaultValue={v.businessName}
              autoComplete="organization"
            />
          </Field>
          <Field id={`${idPrefix}-contact`} label={t("contactName")}>
            <Input
              name="contactName"
              required
              minLength={2}
              maxLength={120}
              defaultValue={v.contactName}
              autoComplete="name"
            />
          </Field>
          <Field id={`${idPrefix}-email`} label={t("email")}>
            <Input
              name="email"
              type="email"
              required
              maxLength={254}
              defaultValue={v.email}
              autoComplete="email"
            />
          </Field>
          <Field id={`${idPrefix}-phone`} label={t("phone")} optionalLabel={t("optional")}>
            <Input
              name="phone"
              type="tel"
              maxLength={30}
              defaultValue={v.phone}
              autoComplete="tel"
            />
          </Field>
          <Field
            id={`${idPrefix}-message`}
            label={t("message")}
            optionalLabel={t("optional")}
            hint={t("messageHint")}
          >
            <Textarea
              name="message"
              maxLength={1000}
              defaultValue={v.message ?? (demo ? t("demoMessage") : undefined)}
            />
          </Field>
          <div aria-hidden className="hidden">
            <label htmlFor={`${idPrefix}-website`}>Website</label>
            <input id={`${idPrefix}-website`} name="website" tabIndex={-1} autoComplete="off" />
          </div>
          {challenge ? (
            <>
              <input type="hidden" name="challenge" value={challenge.challenge} />
              <input type="hidden" name="signature" value={challenge.signature} />
              <input type="hidden" name="solution" value={ready ? solved.solution : ""} />
            </>
          ) : null}
          {ready ? (
            <SubmitButton className="w-full">{t("submit")}</SubmitButton>
          ) : (
            <Button type="button" size="lg" className="w-full" disabled>
              {failed || !challenge ? null : <Loader2 className="animate-spin" aria-hidden />}
              {t("submit")}
            </Button>
          )}
          <p role="status" className="text-muted-foreground text-center text-sm">
            {ready ? null : failed || !challenge ? t("checkFailed") : t("checking")}
          </p>
          <p className="text-muted-foreground text-center text-xs">
            {t.rich("privacy", {
              link: (chunks) => (
                <Link
                  href="/legal/privacy-notice"
                  className="text-primary underline underline-offset-2"
                >
                  {chunks}
                </Link>
              ),
            })}
          </p>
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
