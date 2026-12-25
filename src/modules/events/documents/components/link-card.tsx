"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useTranslations } from "next-intl";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import type { ActionResult } from "@/core/action-result";
import { CopyText } from "@/core/visitor/copy-text";
import { mailto } from "../link";

/**
 * Makes the organiser's private link and shows it once: only its hash is stored. The manager copies
 * it or opens it in their own email app. Taventra sends nothing.
 */
export function LinkCard({
  action,
  fields,
  button,
  hint,
  notice,
  mail,
  openBase,
}: {
  action: (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
  fields: Record<string, string>;
  button: string;
  hint: string;
  /** What making it does to an earlier version; gone once it is made. */
  notice?: string;
  mail: { to: string | null; subject: string; before: string; after: string };
  /** Where the version just made is found; left out when it is this page. */
  openBase?: string;
}) {
  const t = useTranslations("events.documents.link");
  const { state, formAction: run, formRef } = useKeptForm(action, {});
  const made = (state.data as { id: string } | undefined)?.id;
  if (state.status === "success" && state.link)
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="success">{state.message}</Alert>
        <CopyText id="doc-link" label={t("label")} hint={t("once")} value={state.link} />
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary">
            <a
              href={mailto({
                to: mail.to,
                subject: mail.subject,
                body: `${mail.before}\n\n${state.link}\n\n${mail.after}`,
              })}
            >
              {t("email")}
            </a>
          </Button>
          {made && openBase ? (
            <Button asChild variant="secondary">
              <Link href={`${openBase}/${made}`}>{t("open")}</Link>
            </Button>
          ) : null}
        </div>
        <p className="text-muted-foreground text-sm">{t("emailHint")}</p>
      </div>
    );
  return (
    <form ref={formRef} action={run} className="flex flex-col gap-3">
      {state.status === "error" ? (
        <Alert key={state.at} tone="danger">
          {state.message}
        </Alert>
      ) : null}
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {notice ? <Alert live={false}>{notice}</Alert> : null}
      <p className="text-muted-foreground text-sm">{hint}</p>
      <SubmitButton className="self-start">{button}</SubmitButton>
    </form>
  );
}
