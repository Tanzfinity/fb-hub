"use client";

import { useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { readNow } from "../link-figure-actions";

/** Reads one company's accounts now. The limit stands beside it; the database counts, and says when it is over. */
export function ReadNow({
  orgSlug,
  link,
  name,
  reading,
}: {
  orgSlug: string;
  link: string;
  /** Of the company, for a screen reader. */
  name: string;
  /** Somebody, or the night, is reading it. */
  reading: boolean;
}) {
  const t = useTranslations("finance.links.figures");
  if (reading) return <p className="text-muted-foreground text-sm">{t("reading")}</p>;
  return (
    <ActionForm action={readNow} className="gap-2">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="link" value={link} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <SubmitButton size="md" variant="secondary">
          {t("now.button")}
          <span className="sr-only">, {name}</span>
        </SubmitButton>
        <Limit />
      </div>
    </ActionForm>
  );
}

function Limit() {
  const t = useTranslations("finance.links.figures.now");
  const { pending } = useFormStatus();
  return (
    <span role="status" className="text-muted-foreground text-sm">
      {t(pending ? "busy" : "limit")}
    </span>
  );
}
