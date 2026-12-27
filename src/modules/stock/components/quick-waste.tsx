"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/form-controls";
import { recordWaste } from "../actions";
import { GIVEN_REASONS, WASTE_REASONS, formatQuantity, type StockUnit } from "../constants";
import { filterItems } from "../waste";

type Item = { id: string; name: string; unit: StockUnit; on_hand: number };

const SHOWN = 24;
const chip =
  "border-border bg-surface hover:bg-surface-muted focus-visible:ring-ring min-h-11 rounded-(--radius-button) border px-4 py-2 text-left font-medium focus-visible:ring-2 focus-visible:outline-none";

/**
 * Quick waste entry for the kitchen phone: tap an item (often-wasted ones first, or search),
 * type how much, tap a reason, save. Same server action and rules as before (st_record_waste);
 * the device id makes a retry after a lost signal record once.
 */
export function QuickWaste({
  orgSlug,
  items,
  often,
  preselect,
}: {
  orgSlug: string;
  items: Item[];
  often: string[];
  preselect: string;
}) {
  const t = useTranslations("stock");
  const [query, setQuery] = useState("");
  const [itemId, setItemId] = useState(preselect);
  const byId = new Map(items.map((i) => [i.id, i]));
  const chosen = byId.get(itemId);
  const oftenItems = often.map((id) => byId.get(id)).filter((i): i is Item => Boolean(i));
  const matches = filterItems(items, query);
  const unit = (i: Item, n: number) => (n === 1 ? t(`unitsOne.${i.unit}`) : t(`units.${i.unit}`));

  const pick = (id: string) => {
    setItemId(id);
    // Move straight on to the amount once the field is on screen.
    requestAnimationFrame(() => document.getElementById("waste-qty")?.focus());
  };

  return (
    <ActionForm
      action={recordWaste}
      onSuccess={() => {
        setItemId("");
        setQuery("");
      }}
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="itemId" value={itemId} />
      <ClientIdField />

      {chosen ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-muted-foreground text-sm">{t("waste.item")}</span>
            <span className="font-semibold">{chosen.name}</span>
            <span className="text-muted-foreground text-sm">
              {t("waste.onHand", {
                quantity: formatQuantity(chosen.on_hand),
                unit: unit(chosen, chosen.on_hand),
              })}
            </span>
          </div>
          <Button type="button" variant="outline" onClick={() => setItemId("")}>
            {t("waste.change")}
          </Button>
        </div>
      ) : (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-semibold">{t("waste.pickItem")}</legend>
          {oftenItems.length > 0 ? (
            <div className="flex flex-col gap-2">
              <span id="waste-often" className="text-muted-foreground text-sm">
                {t("waste.often")}
              </span>
              <ul aria-labelledby="waste-often" className="flex flex-wrap gap-2">
                {oftenItems.map((i) => (
                  <li key={i.id}>
                    <button type="button" className={chip} onClick={() => pick(i.id)}>
                      {i.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="waste-search">{t("waste.search")}</Label>
            <Input
              id="waste-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              aria-describedby="waste-search-count"
            />
            <p id="waste-search-count" className="text-muted-foreground text-sm" aria-live="polite">
              {matches.length > SHOWN
                ? t("waste.showing", { shown: SHOWN, total: matches.length })
                : t("waste.matches", { count: matches.length })}
            </p>
          </div>
          {matches.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {matches.slice(0, SHOWN).map((i) => (
                <li key={i.id}>
                  <button type="button" className={chip} onClick={() => pick(i.id)}>
                    {i.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </fieldset>
      )}

      {chosen ? (
        <>
          <div className="flex flex-col gap-2">
            <Label htmlFor="waste-qty">
              {t("waste.quantityIn", { unit: t(`units.${chosen.unit}`) })}
            </Label>
            <Input
              id="waste-qty"
              name="quantity"
              inputMode="decimal"
              required
              className="max-w-40"
            />
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold">{t("waste.reason")}</legend>
            <div className="flex flex-wrap gap-x-6">
              {[...WASTE_REASONS, ...GIVEN_REASONS].map((r, n) => (
                <label
                  key={r}
                  className="flex min-h-11 cursor-pointer items-center gap-2 has-checked:font-bold"
                >
                  <input
                    type="radio"
                    name="reason"
                    value={r}
                    defaultChecked={n === 0}
                    className="accent-primary size-5"
                  />
                  {t(`wasteReasons.${r}`)}
                </label>
              ))}
            </div>
            <p className="text-muted-foreground text-sm">{t("waste.givenHint")}</p>
          </fieldset>
          <div className="flex flex-col gap-2">
            <Label htmlFor="waste-note">
              {t("waste.note")}
              <span className="text-muted-foreground ml-1 font-normal">
                ({t("waste.noteHint")})
              </span>
            </Label>
            <Textarea id="waste-note" name="note" maxLength={500} rows={2} />
          </div>
          <SubmitButton className="self-start">{t("waste.save")}</SubmitButton>
        </>
      ) : null}
    </ActionForm>
  );
}
