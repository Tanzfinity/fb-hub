// Who a property's invoices are from, how to pay, and its numbers (events.invoices).
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { saveInvoiceSettings } from "../actions";
import type { InvoiceSettings } from "../data";

export async function InvoiceSettingsForm({
  orgSlug,
  locationId,
  settings: s,
  numbered,
  suggested,
}: {
  orgSlug: string;
  locationId: string;
  settings: InvoiceSettings;
  numbered: boolean;
  /** Taken from the business details of the proposals, for a first time. */
  suggested: { address: string; phone: string; email: string | null } | null;
}) {
  const t = await getTranslations("events.invoices.settings");
  const seller = s ?? suggested;
  return (
    <ActionForm action={saveInvoiceSettings} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <TintBox heading="h2" tone="peach" title={t("seller")} description={t("sellerDescription")}>
        <BoxBody>
          <Field id="inv-set-name" label={t("legalName")} hint={t("legalNameHint")}>
            <Input name="legalName" required maxLength={160} defaultValue={s?.legal_name ?? ""} />
          </Field>
          <Field id="inv-set-address" label={t("address")}>
            <Textarea
              name="address"
              required
              rows={3}
              maxLength={400}
              defaultValue={seller?.address ?? ""}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="inv-set-phone" label={t("phone")}>
              <Input
                name="phone"
                type="tel"
                required
                maxLength={30}
                defaultValue={seller?.phone ?? ""}
              />
            </Field>
            <Field id="inv-set-email" label={t("email")} hint={t("optional")}>
              <Input name="email" type="email" maxLength={200} defaultValue={seller?.email ?? ""} />
            </Field>
            <Field id="inv-set-company" label={t("companyNumber")} hint={t("companyNumberHint")}>
              <Input name="companyNumber" maxLength={20} defaultValue={s?.company_number ?? ""} />
            </Field>
            <Field id="inv-set-vat" label={t("vatNumber")} hint={t("vatNumberHint")}>
              <Input name="vatNumber" maxLength={20} defaultValue={s?.vat_number ?? ""} />
            </Field>
          </div>
        </BoxBody>
      </TintBox>

      <TintBox heading="h2" tone="mauve" title={t("paying")} description={t("payingDescription")}>
        <BoxBody>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field id="inv-set-days" label={t("paymentDays")}>
              <Input
                name="paymentDays"
                inputMode="numeric"
                required
                maxLength={3}
                defaultValue={s?.payment_days ?? 14}
              />
            </Field>
            <Field id="inv-set-bank" label={t("bankName")}>
              <Input
                name="bankName"
                maxLength={120}
                autoComplete="off"
                defaultValue={s?.bank_name ?? ""}
              />
            </Field>
            <Field id="inv-set-sort" label={t("sortCode")}>
              <Input
                name="sortCode"
                inputMode="numeric"
                maxLength={12}
                autoComplete="off"
                defaultValue={s?.sort_code ?? ""}
              />
            </Field>
            <Field id="inv-set-account" label={t("accountNumber")}>
              <Input
                name="accountNumber"
                inputMode="numeric"
                maxLength={12}
                autoComplete="off"
                defaultValue={s?.account_number ?? ""}
              />
            </Field>
          </div>
          <Field id="inv-set-note" label={t("paymentNote")} hint={t("paymentNoteHint")}>
            <Textarea
              name="paymentNote"
              rows={2}
              maxLength={500}
              defaultValue={s?.payment_note ?? ""}
            />
          </Field>
        </BoxBody>
      </TintBox>

      <TintBox heading="h2" tone="cream" title={t("numbers")} description={t("numbersDescription")}>
        <BoxBody>
          {numbered ? <Alert live={false}>{t("fixed")}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="inv-set-prefix" label={t("prefix")} hint={t("prefixHint")}>
              <Input
                name="prefix"
                required
                maxLength={6}
                readOnly={numbered}
                defaultValue={s?.prefix ?? ""}
              />
            </Field>
            <Field id="inv-set-first" label={t("firstNumber")} hint={t("firstNumberHint")}>
              <Input
                name="firstNumber"
                inputMode="numeric"
                required
                maxLength={6}
                readOnly={numbered}
                defaultValue={s?.first_number ?? 1}
              />
            </Field>
          </div>
        </BoxBody>
      </TintBox>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}
