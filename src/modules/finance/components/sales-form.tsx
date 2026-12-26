"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input } from "@/components/ui/form-controls";
import { formatPence } from "@/core/money";
import { saveSales } from "../actions";
import { penceToInput } from "../money";
import { boxOf, savedBox, serverBox, type SalesBox } from "../sales-boxes";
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
  const server = Object.fromEntries(boxes.map((b) => [b.figure, penceToInput(b.pence)]));
  const [seen, setSeen] = useState(server);
  const [state, setState] = useState<Record<string, SalesBox>>(() =>
    Object.fromEntries(boxes.map((b) => [b.figure, boxOf(penceToInput(b.pence))])),
  );
  // The page was brought up to date: box and saved amount move together, and typed words stay.
  const moved = boxes.map((b) => b.figure).filter((f) => server[f] !== seen[f]);
  if (moved.length) {
    setSeen(server);
    setState((old) => ({
      ...old,
      ...Object.fromEntries(
        moved.map((f) => [f, old[f] ? serverBox(old[f], server[f]) : boxOf(server[f])]),
      ),
    }));
  }
  const hint = (figure: Figure, usual: Owner | null) => {
    const newer = state[figure]?.newer ?? null;
    if (newer !== null)
      return newer
        ? t("sales.newer", { amount: formatPence(Math.round(Number(newer) * 100)) })
        : t("sales.newerNone");
    return usual ? t("sales.unchosen", { source: t(`owners.${usual}`) }) : undefined;
  };
  return (
    <ActionForm
      action={async (prev, fd) => {
        const result = await saveSales(prev, fd);
        const { saved = {} } = (result.data ?? {}) as { saved?: Record<string, string> };
        // A box that was saved moves on, also when a later one was refused.
        setState((old) => ({
          ...old,
          ...Object.fromEntries(Object.entries(saved).map(([f, v]) => [f, savedBox(old[f], v)])),
        }));
        return result;
      }}
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="month" value={month} />
      <p className="text-muted-foreground max-w-3xl">{t("sales.without")}</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {boxes.map(({ figure, usual }) => (
          <div key={figure}>
            <input type="hidden" name={`was_${figure}`} value={state[figure]?.was ?? ""} />
            <Field id={`sales-${figure}`} label={t(`figures.${figure}`)} hint={hint(figure, usual)}>
              <Input
                name={figure}
                inputMode="decimal"
                autoComplete="off"
                maxLength={20}
                value={state[figure]?.text ?? ""}
                data-controlled={state[figure]?.text ?? ""}
                onChange={(e) => {
                  const text = e.target.value;
                  setState((old) => ({ ...old, [figure]: { ...old[figure], text } }));
                }}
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
