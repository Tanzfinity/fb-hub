"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { sayNothingSpent } from "../actions";
import type { LineKey } from "../statement";

/** One press: this budgeted cost was £0 in this month. With `undo` it is open again. */
export function NothingSpentForm({
  orgSlug,
  place,
  month,
  line,
  undo = false,
}: {
  orgSlug: string;
  place: string;
  month: string;
  line: LineKey;
  undo?: boolean;
}) {
  const t = useTranslations("finance");
  return (
    <ActionForm action={sayNothingSpent} className="gap-2">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={place} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="line" value={line} />
      {undo ? <input type="hidden" name="undo" value="1" /> : null}
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t(undo ? "start.nothingUndo" : "start.nothingSpent")}
        <span className="sr-only">: {t(`lines.${line}`)}</span>
      </SubmitButton>
    </ActionForm>
  );
}
