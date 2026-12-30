"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Label } from "@/components/ui/form-controls";
import { endOrder, saveOrder } from "../order-actions";
import type { StockUnit } from "../constants";

export type OrderLine = {
  id: string;
  name: string;
  unit: StockUnit;
  quantity: string;
  price: string;
  per: string;
};

/** What was ordered, filled in from the list. A line left empty was not ordered. */
export function SaveOrderForm({
  orgSlug,
  locationId,
  supplierId,
  today,
  lines,
  cancel,
}: {
  orgSlug: string;
  locationId: string;
  supplierId: string;
  today: string;
  lines: OrderLine[];
  cancel: React.ReactNode;
}) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  // One order for one form, however often it is sent.
  const [clientId] = useState(() => crypto.randomUUID());
  return (
    <ActionForm action={saveOrder} errorInView>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="supplierId" value={supplierId} />
      <input type="hidden" name="clientId" value={clientId} suppressHydrationWarning />
      <p>{t("order.save.about")}</p>
      <ul className="flex flex-col">
        {lines.map((l) => (
          <li
            key={l.id}
            className="border-border grid grid-cols-3 items-end gap-3 border-b py-3 sm:grid-cols-[1fr_8rem_7rem_8rem]"
          >
            <input type="hidden" name="item" value={l.id} />
            <p className="font-semibold max-sm:col-span-3">{l.name}</p>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`q-${l.id}`}>{t("quantityIn", { unit: t(`units.${l.unit}`) })}</Label>
              <Input
                id={`q-${l.id}`}
                name={`quantity-${l.id}`}
                aria-label={`${l.name}: ${t("quantityIn", { unit: t(`units.${l.unit}`) })}`}
                inputMode="decimal"
                maxLength={12}
                defaultValue={l.quantity}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`p-${l.id}`}>{t("deliveries.price")}</Label>
              <Input
                id={`p-${l.id}`}
                name={`price-${l.id}`}
                aria-label={`${l.name}: ${t("deliveries.price")}`}
                inputMode="decimal"
                maxLength={12}
                defaultValue={l.price}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`n-${l.id}`}>
                {t("deliveries.priceForUnit", { unit: t(`units.${l.unit}`) })}
              </Label>
              <Input
                id={`n-${l.id}`}
                name={`per-${l.id}`}
                aria-label={`${l.name}: ${t("deliveries.priceForUnit", { unit: t(`units.${l.unit}`) })}`}
                inputMode="decimal"
                maxLength={12}
                defaultValue={l.per}
              />
            </div>
          </li>
        ))}
      </ul>
      <Field id="order-expected" label={t("order.save.expected")} optionalLabel={tc("optional")}>
        <Input type="date" name="expectedOn" min={today} className="max-w-56" />
      </Field>
      <div className="flex flex-wrap gap-3">
        <SubmitButton>{t("order.save.button")}</SubmitButton>
        {cancel}
      </div>
    </ActionForm>
  );
}

export function EndOrderForm({
  orgSlug,
  order,
  started,
}: {
  orgSlug: string;
  order: string;
  started: boolean;
}) {
  const t = useTranslations("stock.order.open");
  return (
    <ActionForm action={endOrder}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="order" value={order} />
      <p>{t(started ? "endHint" : "cancelHint")}</p>
      <SubmitButton variant="secondary" className="self-start">
        {t(started ? "end" : "cancel")}
      </SubmitButton>
    </ActionForm>
  );
}
