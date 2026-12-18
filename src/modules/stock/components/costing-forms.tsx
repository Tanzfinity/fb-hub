"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, X } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Label, Select } from "@/components/ui/form-controls";
import type { StockUnit } from "../constants";
import { VAT_RATES, unitsFor } from "../costing";
import { saveCosting, saveDishPrice } from "../costing-actions";
import { MAX_COSTING_LINES } from "../costing-schemas";

export type CostingItem = { id: string; name: string; unit: StockUnit };
export type CostingSub = { id: string; name: string };
export type CostingLine = {
  itemId: string | null;
  subRecipeId: string | null;
  quantity: number;
  unit: StockUnit;
  note: string | null;
};

type Row = {
  key: number;
  kind: "item" | "sub";
  ref: string;
  quantity: string;
  unit: StockUnit;
  note: string;
};

/**
 * What goes into a dish or sub-recipe: stock items with an amount and unit, and sub-recipes
 * in portions. Saves the whole list at once; costs are worked out on the server.
 */
export function CostingLinesForm({
  orgSlug,
  recipeId,
  isSubRecipe,
  yieldPortions,
  targetGp,
  lines,
  items,
  subRecipes,
}: {
  orgSlug: string;
  recipeId: string;
  isSubRecipe: boolean;
  yieldPortions: number;
  targetGp: number;
  lines: CostingLine[];
  items: CostingItem[];
  subRecipes: CostingSub[];
}) {
  const t = useTranslations("stock.costing.section");
  const tu = useTranslations("stock.units");
  const itemById = new Map(items.map((i) => [i.id, i]));
  const [rows, setRows] = useState<Row[]>(() =>
    lines.map((l, i) => ({
      key: i,
      kind: l.subRecipeId ? "sub" : "item",
      ref: l.subRecipeId ?? l.itemId ?? "",
      quantity: String(l.quantity),
      unit: l.unit,
      note: l.note ?? "",
    })),
  );
  const [nextKey, setNextKey] = useState(lines.length);

  const add = (kind: Row["kind"]) => {
    setRows((r) => [
      ...r,
      { key: nextKey, kind, ref: "", quantity: "", unit: "portion", note: "" },
    ]);
    setNextKey((k) => k + 1);
  };
  const change = (key: number, patch: Partial<Row>) =>
    setRows((r) => r.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const remove = (key: number) => setRows((r) => r.filter((row) => row.key !== key));

  const payload = JSON.stringify(
    rows
      .filter((r) => r.ref)
      .map((r) =>
        r.kind === "sub"
          ? { subRecipeId: r.ref, quantity: r.quantity, unit: "portion", note: r.note }
          : { itemId: r.ref, quantity: r.quantity, unit: r.unit, note: r.note },
      ),
  );

  return (
    <ActionForm action={saveCosting} className="gap-4">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="recipeId" value={recipeId} />
      <input type="hidden" name="lines" value={payload} />
      {!isSubRecipe ? <input type="hidden" name="yieldPortions" value="1" /> : null}

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-semibold">{t("lines")}</legend>
        {rows.length === 0 ? <p className="text-muted-foreground text-sm">{t("noLines")}</p> : null}
        {rows.map((row, i) => {
          const n = i + 1;
          const item = row.kind === "item" ? itemById.get(row.ref) : undefined;
          const units = item ? unitsFor(item.unit) : [];
          return (
            <div
              key={row.key}
              className="border-border grid grid-cols-2 items-end gap-2 border-b pb-3 sm:grid-cols-[minmax(0,2fr)_6rem_7rem_minmax(0,1fr)_auto]"
            >
              <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
                <Label htmlFor={`rc-ref-${row.key}`}>
                  {row.kind === "sub" ? t("subRecipe") : t("item")}
                </Label>
                <Select
                  id={`rc-ref-${row.key}`}
                  value={row.ref}
                  required
                  onChange={(e) => {
                    const picked = itemById.get(e.target.value);
                    change(row.key, {
                      ref: e.target.value,
                      unit: row.kind === "sub" ? "portion" : (picked?.unit ?? row.unit),
                    });
                  }}
                >
                  <option value="">{t("choose")}</option>
                  {(row.kind === "sub" ? subRecipes : items).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`rc-qty-${row.key}`}>{t("amount")}</Label>
                <Input
                  id={`rc-qty-${row.key}`}
                  inputMode="decimal"
                  required
                  value={row.quantity}
                  onChange={(e) => change(row.key, { quantity: e.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`rc-unit-${row.key}`}>{t("unit")}</Label>
                {row.kind === "sub" || units.length <= 1 ? (
                  <Input
                    id={`rc-unit-${row.key}`}
                    readOnly
                    value={tu(row.kind === "sub" ? "portion" : (item?.unit ?? row.unit))}
                  />
                ) : (
                  <Select
                    id={`rc-unit-${row.key}`}
                    value={row.unit}
                    onChange={(e) => change(row.key, { unit: e.target.value as StockUnit })}
                  >
                    {units.map((u) => (
                      <option key={u} value={u}>
                        {tu(u)}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`rc-note-${row.key}`}>{t("note")}</Label>
                <Input
                  id={`rc-note-${row.key}`}
                  maxLength={60}
                  value={row.note}
                  onChange={(e) => change(row.key, { note: e.target.value })}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => remove(row.key)}
                aria-label={t("remove", { n })}
              >
                <X aria-hidden />
              </Button>
            </div>
          );
        })}
        {items.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noItems")}</p>
        ) : null}
        {rows.length < MAX_COSTING_LINES ? (
          <div className="flex flex-wrap gap-2">
            {items.length ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => add("item")}>
                <Plus aria-hidden />
                {t("addItem")}
              </Button>
            ) : null}
            {subRecipes.length ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => add("sub")}>
                <Plus aria-hidden />
                {t("addSub")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        {isSubRecipe ? (
          <Field id={`rc-yield-${recipeId}`} label={t("yield")}>
            <Input
              name="yieldPortions"
              type="number"
              inputMode="numeric"
              min={1}
              max={1000}
              required
              defaultValue={yieldPortions}
            />
          </Field>
        ) : null}
        <Field id={`rc-target-${recipeId}`} label={t("target")}>
          <Input
            name="targetGp"
            type="number"
            inputMode="decimal"
            min={1}
            max={95}
            step={0.1}
            required
            defaultValue={targetGp}
          />
        </Field>
      </div>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

/** The selling price of a dish at one site, including VAT. Empty removes it. */
export function DishPriceForm({
  orgSlug,
  recipeId,
  locationId,
  pricePence,
  vatRate,
}: {
  orgSlug: string;
  recipeId: string;
  locationId: string;
  pricePence: number | null;
  vatRate: number | null;
}) {
  const t = useTranslations("stock.costing.section");
  const id = `rc-price-${locationId}`;
  return (
    <ActionForm action={saveDishPrice} className="gap-3">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="recipeId" value={recipeId} />
      <input type="hidden" name="locationId" value={locationId} />
      <div className="grid grid-cols-2 gap-3">
        <Field id={id} label={t("price")} hint={t("priceHint")}>
          <Input
            name="price"
            inputMode="decimal"
            defaultValue={pricePence == null ? "" : (pricePence / 100).toFixed(2)}
          />
        </Field>
        <Field id={`${id}-vat`} label={t("vat")}>
          <Select name="vatRate" defaultValue={String(vatRate ?? 20)}>
            {VAT_RATES.map((r) => (
              <option key={r} value={r}>
                {t("vatRate", { rate: r })}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <SubmitButton size="sm" className="self-start">
        {t("savePrice")}
      </SubmitButton>
    </ActionForm>
  );
}
