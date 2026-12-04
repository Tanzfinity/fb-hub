import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label, Textarea } from "@/components/ui/form-controls";
import { saveSupplier } from "../actions";

export type SupplierValues = {
  id: string | null;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  account_ref: string | null;
  order_days: string | null;
  notes: string | null;
};

/** Add or change a supplier (stock managers). Works without JavaScript. */
export async function SupplierForm({
  orgSlug,
  values,
}: {
  orgSlug: string;
  values: SupplierValues;
}) {
  const t = await getTranslations("stock.suppliers");
  const tt = await getTranslations("stock");
  const optional = (
    <span className="text-muted-foreground ml-1 font-normal">({tt("optional")})</span>
  );
  return (
    <ActionForm action={saveSupplier}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {values.id ? <input type="hidden" name="supplierId" value={values.id} /> : null}
      <div className="flex flex-col gap-2">
        <Label htmlFor="sup-name">{t("name")}</Label>
        <Input
          id="sup-name"
          name="name"
          required
          minLength={2}
          maxLength={120}
          defaultValue={values.name}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="sup-contact">
            {t("contact")}
            {optional}
          </Label>
          <Input
            id="sup-contact"
            name="contactName"
            maxLength={120}
            defaultValue={values.contact_name ?? ""}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="sup-phone">
            {t("phone")}
            {optional}
          </Label>
          <Input
            id="sup-phone"
            name="phone"
            type="tel"
            maxLength={40}
            defaultValue={values.phone ?? ""}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="sup-email">
            {t("email")}
            {optional}
          </Label>
          <Input
            id="sup-email"
            name="email"
            type="email"
            maxLength={200}
            defaultValue={values.email ?? ""}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="sup-account">
            {t("account")}
            {optional}
          </Label>
          <Input
            id="sup-account"
            name="accountRef"
            maxLength={60}
            defaultValue={values.account_ref ?? ""}
          />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="sup-days">
          {t("orderDays")}
          {optional}
        </Label>
        <Input
          id="sup-days"
          name="orderDays"
          maxLength={200}
          defaultValue={values.order_days ?? ""}
          placeholder={t("orderDaysPlaceholder")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="sup-notes">
          {t("notes")}
          {optional}
        </Label>
        <Textarea
          id="sup-notes"
          name="notes"
          rows={3}
          maxLength={1000}
          defaultValue={values.notes ?? ""}
        />
      </div>
      <SubmitButton className="self-start">{values.id ? t("save") : t("create")}</SubmitButton>
    </ActionForm>
  );
}
