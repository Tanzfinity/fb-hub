"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus, X } from "lucide-react";
import { useNotice } from "@/components/forms/notices";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { bookDelivery } from "../actions";
import { MAX_DELIVERY_LINES, type StockUnit } from "../constants";

type Item = {
  id: string;
  name: string;
  unit: StockUnit;
  supplier_id: string | null;
  unit_cost_pence: number | null;
};
type Line = { key: number; itemId: string; quantity: string; cost: string };

const pounds = (pence: number | null) => (pence === null ? "" : (pence / 100).toFixed(2));

/**
 * Books a delivery in: supplier, reference and one line per item. Managers also see the
 * cost per unit (filled in from the item); everyone else books quantities only.
 */
export function DeliveryForm({
  orgSlug,
  locationId,
  items,
  suppliers,
  manager,
}: {
  orgSlug: string;
  locationId: string;
  items: Item[];
  suppliers: { id: string; name: string }[];
  manager: boolean;
}) {
  const t = useTranslations("stock");
  const notice = useNotice();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const nextKey = useRef(1);
  const clientId = useRef<string | null>(null);
  const [supplierId, setSupplierId] = useState("");
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 0, itemId: "", quantity: "", cost: "" }]);
  const [error, setError] = useState<string | null>(null);

  // Items from the chosen supplier first, then the rest.
  const ordered = supplierId
    ? [
        ...items.filter((i) => i.supplier_id === supplierId),
        ...items.filter((i) => i.supplier_id !== supplierId),
      ]
    : items;
  const byId = new Map(items.map((i) => [i.id, i]));

  const change = (key: number, patch: Partial<Line>) => {
    clientId.current = null;
    setLines((rows) =>
      rows.map((r) => {
        if (r.key !== key) return r;
        const next = { ...r, ...patch };
        if (patch.itemId !== undefined && manager) {
          next.cost = pounds(byId.get(patch.itemId)?.unit_cost_pence ?? null);
        }
        return next;
      }),
    );
  };
  const addLine = () =>
    setLines((rows) => [...rows, { key: nextKey.current++, itemId: "", quantity: "", cost: "" }]);
  const removeLine = (key: number) => setLines((rows) => rows.filter((r) => r.key !== key));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const filled = lines.filter((l) => l.itemId);
    if (filled.length === 0) {
      setError(t("deliveries.noLines"));
      return;
    }
    // Keep the same key for a retry of the same delivery, so it is booked once.
    clientId.current ??= crypto.randomUUID();
    const id = clientId.current;
    startTransition(async () => {
      const result = await bookDelivery({
        orgSlug,
        locationId,
        supplierId: supplierId || null,
        reference: reference || null,
        clientId: id,
        lines: filled.map((l) => ({
          itemId: l.itemId,
          quantity: l.quantity,
          cost: manager ? l.cost || null : null,
        })),
      });
      if (result.status === "error") {
        setError(result.message ?? t("deliveries.failed"));
        return;
      }
      clientId.current = null;
      setLines([{ key: nextKey.current++, itemId: "", quantity: "", cost: "" }]);
      setReference("");
      if (result.message) notice?.(result.message);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="del-supplier">{t("deliveries.supplier")}</Label>
          <Select
            id="del-supplier"
            value={supplierId}
            onChange={(e) => {
              clientId.current = null;
              setSupplierId(e.target.value);
            }}
          >
            <option value="">{t("deliveries.noSupplier")}</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="del-ref">
            {t("deliveries.reference")}
            <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
          </Label>
          <Input
            id="del-ref"
            maxLength={60}
            value={reference}
            onChange={(e) => {
              clientId.current = null;
              setReference(e.target.value);
            }}
            placeholder={t("deliveries.referencePlaceholder")}
          />
        </div>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-semibold">{t("deliveries.lines")}</legend>
        {lines.map((line, index) => {
          const item = byId.get(line.itemId);
          const n = index + 1;
          return (
            <div
              key={line.key}
              className="border-border flex flex-wrap items-end gap-3 rounded-md border p-3"
            >
              <div className="flex min-w-48 flex-1 flex-col gap-1">
                <Label htmlFor={`del-item-${line.key}`}>{t("deliveries.lineItem", { n })}</Label>
                <Select
                  id={`del-item-${line.key}`}
                  value={line.itemId}
                  onChange={(e) => change(line.key, { itemId: e.target.value })}
                >
                  <option value="">{t("deliveries.chooseItem")}</option>
                  {ordered.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex w-32 flex-col gap-1">
                <Label htmlFor={`del-qty-${line.key}`}>
                  {item ? t("quantityIn", { unit: t(`units.${item.unit}`) }) : t("quantity")}
                </Label>
                <Input
                  id={`del-qty-${line.key}`}
                  inputMode="decimal"
                  value={line.quantity}
                  required={!!line.itemId}
                  onChange={(e) => change(line.key, { quantity: e.target.value })}
                />
              </div>
              {manager ? (
                <div className="flex w-32 flex-col gap-1">
                  <Label htmlFor={`del-cost-${line.key}`}>{t("deliveries.costPerUnit")}</Label>
                  <Input
                    id={`del-cost-${line.key}`}
                    inputMode="decimal"
                    value={line.cost}
                    onChange={(e) => change(line.key, { cost: e.target.value })}
                  />
                </div>
              ) : null}
              {lines.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => removeLine(line.key)}
                  aria-label={t("deliveries.removeLine", { n })}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </div>
          );
        })}
        {lines.length < MAX_DELIVERY_LINES ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="self-start"
            onClick={addLine}
          >
            <Plus aria-hidden />
            {t("deliveries.addLine")}
          </Button>
        ) : null}
      </fieldset>
      {manager ? <p className="text-muted-foreground text-xs">{t("deliveries.costHint")}</p> : null}
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? t("saving") : t("deliveries.save")}
      </Button>
    </form>
  );
}
