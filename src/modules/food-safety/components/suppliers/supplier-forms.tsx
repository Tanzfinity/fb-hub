import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { removeSupplierDocument, saveSupplier, setSupplierStatus } from "../../suppliers/actions";
import { HYGIENE_RATINGS, SUPPLIER_STATUSES } from "../../suppliers/constants";
import type { SupplierStatus } from "../../suppliers/rules";

type LastCheck = {
  status: SupplierStatus;
  la_registered: boolean | null;
  hygiene_rating: string | null;
  rating_checked_on: string | null;
  certification: string | null;
  certification_expires_on: string | null;
  has_food_safety_system: boolean | null;
  products: string | null;
} | null;

const yesNo = (v: boolean | null | undefined) => (v === true ? "yes" : v === false ? "no" : "");

/**
 * The approval checks (the questions the FSA's supplier guidance asks) and the decision.
 * Starts from the last decision's answers so a review only changes what changed.
 */
export async function SupplierStatusForm({
  orgSlug,
  supplierId,
  last,
}: {
  orgSlug: string;
  supplierId: string;
  last: LastCheck;
}) {
  const t = await getTranslations("foodSafety.suppliers");
  const yn = (name: string, id: string, label: string, value: boolean | null | undefined) => (
    <Field id={id} label={label} optionalLabel={t("optional")}>
      <Select name={name} defaultValue={yesNo(value)}>
        <option value="">{t("checks.notChecked")}</option>
        <option value="yes">{t("checks.yes")}</option>
        <option value="no">{t("checks.no")}</option>
      </Select>
    </Field>
  );
  return (
    <ActionForm action={setSupplierStatus} className="gap-5">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="supplierId" value={supplierId} />
      <div className="grid gap-4 sm:grid-cols-2">
        {yn("laRegistered", "check-la", t("checks.laRegistered"), last?.la_registered)}
        <Field id="check-rating" label={t("checks.hygieneRating")} optionalLabel={t("optional")}>
          <Select name="hygieneRating" defaultValue={last?.hygiene_rating ?? ""}>
            <option value="">{t("checks.notChecked")}</option>
            {HYGIENE_RATINGS.map((r) => (
              <option key={r} value={r}>
                {t(`ratings.${r}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id="check-rating-on"
          label={t("checks.ratingCheckedOn")}
          optionalLabel={t("optional")}
        >
          <Input name="ratingCheckedOn" type="date" defaultValue={last?.rating_checked_on ?? ""} />
        </Field>
        {yn(
          "hasFoodSafetySystem",
          "check-fsms",
          t("checks.hasFoodSafetySystem"),
          last?.has_food_safety_system,
        )}
        <Field
          id="check-cert"
          label={t("checks.certification")}
          hint={t("checks.certificationHint")}
          optionalLabel={t("optional")}
        >
          <Input name="certification" maxLength={200} defaultValue={last?.certification ?? ""} />
        </Field>
        <Field
          id="check-cert-expires"
          label={t("checks.certificationExpiresOn")}
          optionalLabel={t("optional")}
        >
          <Input
            name="certificationExpiresOn"
            type="date"
            defaultValue={last?.certification_expires_on ?? ""}
          />
        </Field>
      </div>
      <Field id="check-products" label={t("checks.products")} optionalLabel={t("optional")}>
        <Input name="products" maxLength={500} defaultValue={last?.products ?? ""} />
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t("checks.decision")}</legend>
        <div className="flex flex-wrap gap-2">
          {SUPPLIER_STATUSES.map((s) => (
            <label
              key={s}
              className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring relative flex min-h-11 cursor-pointer items-center justify-center rounded-md border-[1.5px] px-4 text-sm font-medium has-focus-visible:outline-2"
            >
              <input
                type="radio"
                name="status"
                value={s}
                required
                defaultChecked={s === (last?.status ?? "approved")}
                className="sr-only"
              />
              {t(`statuses.${s}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="check-condition" label={t("checks.condition")} hint={t("checks.conditionHint")}>
          <Textarea name="conditionText" maxLength={500} className="min-h-20" />
        </Field>
        <Field id="check-reason" label={t("checks.reason")} hint={t("checks.reasonHint")}>
          <Textarea name="reason" maxLength={500} className="min-h-20" />
        </Field>
        <Field
          id="check-review"
          label={t("checks.reviewDueOn")}
          hint={t("checks.reviewDueOnHint")}
          optionalLabel={t("optional")}
        >
          <Input name="reviewDueOn" type="date" />
        </Field>
      </div>
      <Field id="check-notes" label={t("checks.notes")} optionalLabel={t("optional")}>
        <Textarea name="notes" maxLength={1000} className="min-h-20" />
      </Field>
      <SubmitButton className="self-start">{t("checks.save")}</SubmitButton>
    </ActionForm>
  );
}

/** Name, contact and address. Without a supplier, adds a new one (not yet assessed). */
export async function SupplierDetailsForm({
  orgSlug,
  supplier,
}: {
  orgSlug: string;
  supplier?: {
    id: string;
    name: string;
    contact_name: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
  };
}) {
  const t = await getTranslations("foodSafety.suppliers");
  const id = supplier ? `supplier-${supplier.id}` : "supplier-new";
  return (
    <ActionForm action={saveSupplier} className="gap-4">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="supplierId" value={supplier?.id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-name`} label={t("fields.name")}>
          <Input name="name" required minLength={2} maxLength={120} defaultValue={supplier?.name} />
        </Field>
        <Field id={`${id}-contact`} label={t("fields.contact")} optionalLabel={t("optional")}>
          <Input name="contactName" maxLength={120} defaultValue={supplier?.contact_name ?? ""} />
        </Field>
        <Field id={`${id}-phone`} label={t("fields.phone")} optionalLabel={t("optional")}>
          <Input
            name="phone"
            type="tel"
            maxLength={40}
            defaultValue={supplier?.phone ?? ""}
            autoComplete="off"
          />
        </Field>
        <Field id={`${id}-email`} label={t("fields.email")} optionalLabel={t("optional")}>
          <Input
            name="email"
            type="email"
            maxLength={200}
            defaultValue={supplier?.email ?? ""}
            autoComplete="off"
          />
        </Field>
      </div>
      <Field id={`${id}-address`} label={t("fields.address")} optionalLabel={t("optional")}>
        <Input name="address" maxLength={300} defaultValue={supplier?.address ?? ""} />
      </Field>
      <SubmitButton className="self-start">{supplier ? t("save") : t("add")}</SubmitButton>
    </ActionForm>
  );
}

/** One-button form to remove a document. */
export async function RemoveSupplierDocument({
  orgSlug,
  documentId,
  title,
}: {
  orgSlug: string;
  documentId: string;
  title: string;
}) {
  const t = await getTranslations("foodSafety.suppliers.documents");
  return (
    <ActionForm action={removeSupplierDocument} className="gap-2">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="documentId" value={documentId} />
      <SubmitButton variant="secondary" aria-label={t("removeNamed", { title })}>
        {t("remove")}
      </SubmitButton>
    </ActionForm>
  );
}
