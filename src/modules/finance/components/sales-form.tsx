"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input } from "@/components/ui/form-controls";
import { saveSales } from "../actions";
import { penceToInput } from "../money";
import type { Figure, Owner } from "../setup";

/** The sales of one month at one property, one box for each type that is typed here. */
export function SalesForm({
  orgSlug,
  locationId,
  month,
  boxes,
}: {
  orgSlug: string;
  locationId: string;
  month: string;
  boxes: { figure: Figure; pence: number | null; usual: Owner | null }[];
}) {
  const t = useTranslations("finance");
  // What the person had in front of them, not what is saved by the time they send it: the database compares the
  // two. A box that was saved moves on, also when a later one was refused.
  const [was, setWas] = useState<Record<string, string>>(() =>
    Object.fromEntries(boxes.map((b) => [b.figure, penceToInput(b.pence)])),
  );
  return (
    <ActionForm
      action={async (prev, fd) => {
        const result = await saveSales(prev, fd);
        const { saved = {} } = (result.data ?? {}) as { saved?: Record<string, string> };
        setWas((old) => ({ ...old, ...saved }));
        return result;
      }}
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="month" value={month} />
      <p className="text-muted-foreground max-w-3xl">{t("sales.without")}</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {boxes.map(({ figure, pence, usual }) => (
          <div key={figure}>
            <input type="hidden" name={`was_${figure}`} value={was[figure] ?? ""} />
            <Field
              id={`sales-${figure}`}
              label={t(`figures.${figure}`)}
              hint={usual ? t("sales.unchosen", { source: t(`owners.${usual}`) }) : undefined}
            >
              <Input
                name={figure}
                inputMode="decimal"
                autoComplete="off"
                maxLength={20}
                defaultValue={penceToInput(pence)}
              />
            </Field>
          </div>
        ))}
      </div>
      <SubmitButton className="self-start">{t("sales.save")}</SubmitButton>
    </ActionForm>
  );
}

/** Takes away an amount that was typed before another source was chosen. */
export function RemoveSalesForm({
  orgSlug,
  locationId,
  month,
  figure,
  pence,
}: {
  orgSlug: string;
  locationId: string;
  month: string;
  figure: Figure;
  pence: number;
}) {
  const t = useTranslations("finance.sales");
  return (
    <ActionForm action={saveSales} className="shrink-0">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name={`was_${figure}`} value={penceToInput(pence)} />
      <input type="hidden" name={figure} value="" />
      <SubmitButton variant="secondary" size="sm">
        {t("remove")}
      </SubmitButton>
    </ActionForm>
  );
}
