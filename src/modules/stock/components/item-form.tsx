import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { saveItem } from "../actions";
import {
  STOCK_CATEGORIES,
  STOCK_UNITS,
  formatQuantity,
  type StockCategory,
  type StockUnit,
} from "../constants";
import { priceFor } from "../cost";

export type ItemFormValues = {
  id: string | null;
  location_id: string | null;
  name: string;
  category: StockCategory;
  unit: StockUnit;
  storage_area: string | null;
  supplier_id: string | null;
  supplier_code: string | null;
  /** In pence, and not always whole. */
  unit_cost_pence: number;
  par_level: number | null;
  reorder_level: number | null;
};

const qty = (v: number | null) => (v === null ? "" : formatQuantity(v).replace(/,/g, ""));

/** Managers add or change a stock item. Works without JavaScript. */
export async function ItemForm({
  orgSlug,
  values,
  properties,
  suppliers,
}: {
  orgSlug: string;
  values: ItemFormValues;
  properties: { id: string; name: string }[];
  suppliers: { id: string; name: string; archived_at: string | null }[];
}) {
  const t = await getTranslations("stock");
  const creating = !values.id;
  const paid = priceFor(values.unit_cost_pence);
  const choosable = suppliers.filter((s) => !s.archived_at || s.id === values.supplier_id);
  return (
    <ActionForm action={saveItem}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {values.id ? <input type="hidden" name="itemId" value={values.id} /> : null}
      <div className="flex flex-col gap-2">
        <Label htmlFor="item-name">{t("items.name")}</Label>
        <Input
          id="item-name"
          name="name"
          required
          minLength={2}
          maxLength={120}
          defaultValue={values.name}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {creating ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="item-location">{t("property")}</Label>
            <Select
              id="item-location"
              name="locationId"
              required
              defaultValue={values.location_id ?? properties[0]?.id}
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          <Label htmlFor="item-category">{t("items.category")}</Label>
          <Select id="item-category" name="category" defaultValue={values.category}>
            {STOCK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="item-unit">{t("items.unit")}</Label>
          <Select
            id="item-unit"
            name="unit"
            defaultValue={values.unit}
            aria-describedby="item-unit-hint"
          >
            {STOCK_UNITS.map((u) => (
              <option key={u} value={u}>
                {t(`units.${u}`)}
              </option>
            ))}
          </Select>
          <p id="item-unit-hint" className="text-muted-foreground text-xs">
            {t("items.unitHint")}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="item-area">
            {t("items.storageArea")}
            <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
          </Label>
          <Input
            id="item-area"
            name="storageArea"
            maxLength={60}
            defaultValue={values.storage_area ?? ""}
            placeholder={t("items.storageAreaPlaceholder")}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="item-supplier">
            {t("items.supplier")}
            <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
          </Label>
          <Select id="item-supplier" name="supplierId" defaultValue={values.supplier_id ?? ""}>
            <option value="">{t("items.noSupplier")}</option>
            {choosable.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="item-code">
            {t("items.supplierCode")}
            <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
          </Label>
          <Input
            id="item-code"
            name="supplierCode"
            maxLength={60}
            defaultValue={values.supplier_code ?? ""}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="item-cost">{t("items.cost")}</Label>
          <div className="flex items-center gap-2">
            <span aria-hidden>£</span>
            <Input
              id="item-cost"
              name="cost"
              inputMode="decimal"
              className="w-28"
              defaultValue={paid.price}
              aria-describedby="item-cost-hint"
            />
            <label htmlFor="item-cost-per">{t("items.costFor")}</label>
            <Input
              id="item-cost-per"
              name="costPer"
              inputMode="decimal"
              className="w-24"
              defaultValue={paid.per}
              aria-describedby="item-cost-hint"
            />
          </div>
          <p id="item-cost-hint" className="text-muted-foreground text-xs">
            {t("items.costHint")}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="item-reorder">
            {t("items.reorder")}
            <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
          </Label>
          <Input
            id="item-reorder"
            name="reorder"
            inputMode="decimal"
            className="w-32"
            defaultValue={qty(values.reorder_level)}
            aria-describedby="item-reorder-hint"
          />
          <p id="item-reorder-hint" className="text-muted-foreground text-xs">
            {t("items.reorderHint")}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="item-par">
            {t("items.par")}
            <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
          </Label>
          <Input
            id="item-par"
            name="par"
            inputMode="decimal"
            className="w-32"
            defaultValue={qty(values.par_level)}
            aria-describedby="item-par-hint"
          />
          <p id="item-par-hint" className="text-muted-foreground text-xs">
            {t("items.parHint")}
          </p>
        </div>
        {creating ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="item-opening">
              {t("items.opening")}
              <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
            </Label>
            <Input
              id="item-opening"
              name="opening"
              inputMode="decimal"
              className="w-32"
              aria-describedby="item-opening-hint"
            />
            <p id="item-opening-hint" className="text-muted-foreground text-xs">
              {t("items.openingHint")}
            </p>
          </div>
        ) : null}
      </div>
      <SubmitButton className="self-start">
        {creating ? t("items.create") : t("items.save")}
      </SubmitButton>
    </ActionForm>
  );
}
