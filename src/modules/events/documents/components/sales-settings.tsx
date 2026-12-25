// The property's price list and business details (events.manage). The database checks it all again.
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Tick } from "@/core/visitor/tick";
import { SHEET_SECTIONS } from "../../constants";
import { savePrice, saveSeller } from "../actions";
import type { loadSeller, PriceItem } from "../data";
import { lineFrom } from "../draft";
import { VatOptions } from "./vat-options";

type Seller = Awaited<ReturnType<typeof loadSeller>>["seller"];

export async function SellerForm({
  orgSlug,
  locationId,
  seller: s,
}: {
  orgSlug: string;
  locationId: string;
  seller: Seller;
}) {
  const t = await getTranslations("events.sales.seller");
  return (
    <ActionForm action={saveSeller}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <Field id="ev-sell-name" label={t("name")} hint={t("nameHint")}>
        <Input name="name" required maxLength={120} defaultValue={s?.seller_name ?? ""} />
      </Field>
      <Field id="ev-sell-address" label={t("address")}>
        <Textarea
          name="address"
          required
          rows={3}
          maxLength={400}
          defaultValue={s?.address ?? ""}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ev-sell-phone" label={t("phone")}>
          <Input name="phone" type="tel" required maxLength={30} defaultValue={s?.phone ?? ""} />
        </Field>
        <Field id="ev-sell-email" label={t("email")} hint={t("optional")}>
          <Input name="email" type="email" maxLength={200} defaultValue={s?.email ?? ""} />
        </Field>
      </div>
      <Field id="ev-sell-privacy" label={t("privacyUrl")} hint={t("privacyUrlHint")}>
        <Input
          name="privacyUrl"
          type="url"
          maxLength={300}
          placeholder="https://"
          defaultValue={s?.privacy_url ?? ""}
        />
      </Field>
      <Tick
        id="ev-sell"
        name="vatRegistered"
        checked={s?.vat_registered ?? false}
        label={t("vatRegistered")}
        hint={t("vatRegisteredHint")}
      />
      <Tick
        id="ev-sell"
        name="showExVat"
        checked={s?.show_ex_vat ?? false}
        label={t("showExVat")}
        hint={t("showExVatHint")}
      />
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

/** One price: a new one when `item` is left out. */
export async function PriceForm({
  orgSlug,
  locationId,
  item,
}: {
  orgSlug: string;
  locationId: string;
  item?: PriceItem;
}) {
  const [t, ts] = await Promise.all([
    getTranslations("events.sales.prices"),
    getTranslations("events.sections"),
  ]);
  const id = `ev-price-${item?.id ?? "new"}`;
  const now = item ? lineFrom(item, 1) : null;
  return (
    <ActionForm action={savePrice}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="itemId" value={item?.id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-name`} label={t("name")}>
          <Input name="name" required maxLength={120} defaultValue={now?.name} />
        </Field>
        <Field id={`${id}-note`} label={t("note")} hint={t("noteHint")}>
          <Input name="note" maxLength={300} defaultValue={now?.note} />
        </Field>
        <Field id={`${id}-price`} label={t("price")} hint={t("priceHint")}>
          <Input
            name="price"
            inputMode="decimal"
            required
            maxLength={20}
            defaultValue={now?.price}
          />
        </Field>
        <Field id={`${id}-per`} label={t("charged")}>
          <Select name="perPerson" defaultValue={now && !now.perPerson ? "0" : "1"}>
            <option value="1">{t("perPerson")}</option>
            <option value="0">{t("fixed")}</option>
          </Select>
        </Field>
        <Field id={`${id}-vat`} label={t("vat")} hint={t("vatHint")}>
          <Select name="vat" defaultValue={now?.vat ?? "2000"}>
            <VatOptions current={now?.vat ?? "2000"} />
          </Select>
        </Field>
        <Field id={`${id}-section`} label={t("section")} hint={t("sectionHint")}>
          <Select name="section" defaultValue={now?.section ?? "food"}>
            {SHEET_SECTIONS.map((s) => (
              <option key={s} value={s}>
                {ts(s)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <SubmitButton size="sm" className="self-start">
        {item ? t("save") : t("add")}
      </SubmitButton>
    </ActionForm>
  );
}
