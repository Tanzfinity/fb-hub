"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { penceToInput } from "../money";
import {
  keepAsset,
  removeAsset,
  saveAsset,
  saveAssetsFrom,
  saveCapexCheck,
} from "../purchase-actions";
import type { CapexCheck, OwnedItem } from "../purchase-load";
import { GONE } from "../purchase-schemas";
import { WHOLE_BUSINESS } from "../schemas";
import { AREAS } from "../statement";
import { MonthSelect, PoundsInput } from "./cost-fields";

export type FromPurchase = {
  id: string;
  name: string;
  place: string;
  area: string;
  in_use_from: string;
  cost_pence: number;
};

/** Something the business owns: a new one, or a change to one. */
export function AssetForm({
  orgSlug,
  places,
  purchases,
  item,
  listFrom,
  start,
}: {
  orgSlug: string;
  places: { value: string; label: string }[];
  /** In use and not in the list yet. */
  purchases: FromPurchase[];
  item?: OwnedItem;
  /** The month from which the list counts. */
  listFrom: string;
  /** The purchase to begin with. */
  start?: string;
}) {
  const t = useTranslations("finance.capex.items");
  const tf = useTranslations("finance");
  const key = item?.id ?? "new";
  const [picked, setPicked] = useState(purchases.find((p) => p.id === start)?.id ?? "");
  const from = purchases.find((p) => p.id === picked);
  // Worked out from the cost, the day and the years, so a change to one of them works it out again. Nothing for an item put to use after the list started.
  const [again, setAgain] = useState(false);
  const written =
    again || !item || item.in_use_from.slice(0, 7) >= listFrom.slice(0, 7)
      ? null
      : item.written_down_pence;
  const workOut = () => setAgain(true);
  // A closed month counted it: only its name and the part of the business can change.
  const fixed = item?.fixed ?? false;
  const locked = { readOnly: fixed, "aria-readonly": fixed || undefined };
  return (
    <ActionForm action={saveAsset}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {item ? (
        <>
          <input type="hidden" name="id" value={item.id} />
          <input type="hidden" name="seen" value={item.seen} />
          <input type="hidden" name="purchase" value={item.purchase_id ?? ""} />
          <input type="hidden" name="locationId" value={item.location_id ?? WHOLE_BUSINESS} />
        </>
      ) : purchases.length ? (
        <div className="max-w-md">
          <Field id="item-purchase" label={t("fromPurchase")}>
            <Select name="purchase" value={picked} onChange={(e) => setPicked(e.target.value)}>
              <option value="">{t("noPurchase")}</option>
              {purchases.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : null}
      {fixed ? <p className="text-muted-foreground">{t("fixed")}</p> : null}
      <div key={picked} className="grid gap-4 sm:grid-cols-2">
        <Field id={`item-name-${key}`} label={t("itemName")}>
          <Input
            name="name"
            required
            minLength={2}
            maxLength={120}
            defaultValue={item?.name ?? from?.name}
          />
        </Field>
        {item ? null : (
          <Field id="item-place" label={t("property")}>
            <Select
              name="locationId"
              required
              defaultValue={from?.place ?? (places.length === 1 ? places[0].value : "")}
            >
              <option value="">{tf("capex.form.choose")}</option>
              {places.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field id={`item-area-${key}`} label={t("area")}>
          <Select name="area" defaultValue={item?.area ?? from?.area ?? "shared"}>
            {AREAS.map((a) => (
              <option key={a} value={a}>
                {tf(`areas.${a}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`item-cost-${key}`} label={t("itemCost")}>
          <PoundsInput
            name="cost"
            required
            {...locked}
            onChange={workOut}
            defaultValue={penceToInput(item?.cost_pence ?? from?.cost_pence ?? null)}
          />
        </Field>
        <Field id={`item-bought-${key}`} label={t("boughtOn")}>
          <Input
            type="date"
            name="boughtOn"
            {...locked}
            defaultValue={item?.bought_on ?? from?.in_use_from ?? ""}
          />
        </Field>
        <Field id={`item-use-${key}`} label={t("inUseFrom")}>
          <Input
            type="date"
            name="inUseFrom"
            required
            {...locked}
            onChange={workOut}
            defaultValue={item?.in_use_from ?? from?.in_use_from ?? ""}
          />
        </Field>
        <Field id={`item-life-${key}`} label={t("life")}>
          <Input
            name="lifeYears"
            inputMode="decimal"
            autoComplete="off"
            maxLength={5}
            required
            {...locked}
            onChange={workOut}
            defaultValue={item ? String(Number((item.life_months / 12).toFixed(2))) : ""}
          />
        </Field>
        <Field id={`item-end-${key}`} label={t("endValue")} hint={t("endValueHint")}>
          <PoundsInput
            name="endValue"
            {...locked}
            onChange={workOut}
            defaultValue={penceToInput(item?.end_value_pence ?? 0)}
          />
        </Field>
        <Field id={`item-written-${key}`} label={t("writtenDown")} hint={t("writtenDownHint")}>
          <PoundsInput
            key={String(again)}
            name="writtenDown"
            {...locked}
            defaultValue={penceToInput(written)}
          />
        </Field>
      </div>
      {fixed ? (
        <input type="hidden" name="software" value={item?.intangible ? "1" : ""} />
      ) : (
        <CheckboxTile
          name="software"
          value="1"
          label={t("software")}
          defaultChecked={item?.intangible}
          className="self-start"
        />
      )}
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

export function GoneForm({
  orgSlug,
  item,
  today,
}: {
  orgSlug: string;
  item: OwnedItem;
  today: string;
}) {
  const t = useTranslations("finance.capex.items");
  const [how, setHow] = useState<string>("sold");
  return (
    <ActionForm action={removeAsset}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="seen" value={item.seen} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`gone-how-${item.id}`} label={t("how")}>
          <Select name="how" value={how} onChange={(e) => setHow(e.target.value)}>
            {GONE.map((k) => (
              <option key={k} value={k}>
                {t(`goneWords.${k}`)}
              </option>
            ))}
            {item.fixed ? null : <option value="mistake">{t("mistake")}</option>}
          </Select>
        </Field>
        {how === "mistake" ? null : (
          <Field id={`gone-on-${item.id}`} label={t("on")}>
            <Input
              type="date"
              name="on"
              required
              min={item.in_use_from}
              max={today}
              defaultValue={today}
            />
          </Field>
        )}
        {how === "sold" ? (
          <Field id={`gone-sold-${item.id}`} label={t("sold")}>
            <PoundsInput name="sold" required />
          </Field>
        ) : null}
      </div>
      <SubmitButton variant="secondary" className="self-start">
        {t("removeButton")}
      </SubmitButton>
    </ActionForm>
  );
}

export function KeepForm({ orgSlug, id, name }: { orgSlug: string; id: string; name: string }) {
  const t = useTranslations("finance.capex.items");
  return (
    <ActionForm action={keepAsset}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="secondary">
        <span>
          {t("keep")}
          <span className="sr-only">, {name}</span>
        </span>
      </SubmitButton>
    </ActionForm>
  );
}

export function CapexCheckForm({
  orgSlug,
  company,
  year,
  saved,
}: {
  orgSlug: string;
  company: string;
  year: string;
  saved: CapexCheck;
}) {
  const t = useTranslations("finance.capex.check");
  return (
    <ActionForm action={saveCapexCheck}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="company" value={company} />
      <input type="hidden" name="year" value={year} />
      <div className="grid gap-4 sm:grid-cols-2">
        {(["opening", "closing", "depreciation", "gone"] as const).map((k) => (
          <Field key={k} id={`check-${k}`} label={t(k)}>
            <PoundsInput name={k} required defaultValue={penceToInput(saved[k])} />
          </Field>
        ))}
      </div>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

/** From which month depreciation comes from the list. */
export function AssetsFromForm({
  orgSlug,
  from,
  months,
}: {
  orgSlug: string;
  from: string | null;
  months: string[];
}) {
  const t = useTranslations("finance.setup");
  return (
    <ActionForm action={saveAssetsFrom}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <div className="max-w-sm">
        <Field id="assets-from" label={t("owned.from")} hint={t("owned.fromHint")}>
          <MonthSelect name="assetsFrom" months={months} value={from} empty={t("owned.notKept")} />
        </Field>
      </div>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}
