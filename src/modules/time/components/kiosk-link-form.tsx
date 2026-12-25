"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, ExternalLink, Tablet } from "lucide-react";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { SubmitButton } from "@/components/forms/submit-button";
import type { ActionResult } from "@/core/action-result";
import { createKioskLink } from "../actions";

/** Makes the secret link for the property's tablet and shows it once. */
export function KioskLinkForm({
  orgSlug,
  locationId,
  hasLink,
}: {
  orgSlug: string;
  locationId: string;
  hasLink: boolean;
}) {
  const t = useTranslations("time.setup");
  const { state, formAction: action, formRef } = useKeptForm<ActionResult>(createKioskLink, {});
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      {state.status === "error" && state.message ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}
      {state.status === "success" && state.link ? (
        <div
          key={state.at}
          className="border-success/30 bg-success/8 flex flex-col gap-3 rounded-md border p-4"
          role="status"
        >
          <p className="text-sm font-semibold">{t("linkReady")}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              readOnly
              value={state.link}
              aria-label={t("linkLabel")}
              onFocus={(e) => e.currentTarget.select()}
              className="font-mono text-sm"
            />
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(state.link!);
                setCopied(true);
                setTimeout(() => setCopied(false), 2500);
              }}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied ? t("copied") : t("copy")}
            </Button>
            <Button asChild variant="secondary">
              <a href={state.link} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden />
                {t("openHere")}
              </a>
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">{t("linkOnce")}</p>
        </div>
      ) : null}
      <form ref={formRef} action={action}>
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="locationId" value={locationId} />
        <SubmitButton size="md" variant={hasLink ? "secondary" : "primary"}>
          <Tablet aria-hidden />
          {hasLink ? t("newLink") : t("makeLink")}
        </SubmitButton>
      </form>
    </div>
  );
}
