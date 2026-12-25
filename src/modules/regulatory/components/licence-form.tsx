import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import type { Property } from "@/core/properties";
import { saveLicence } from "../licence-actions";
import type { LicenceRow } from "../licence-data";
import { LICENCE_STATUSES, LICENCE_TYPES } from "../licences";

/** Adds a licence to the register, or changes one (`licence`). */
export async function LicenceForm({
  orgSlug,
  properties,
  people,
  licence,
}: {
  orgSlug: string;
  properties: Property[];
  people: { membershipId: string; name: string }[];
  licence?: LicenceRow;
}) {
  const t = await getTranslations("regulatory");
  const p = licence ? `reg-lic-${licence.id}` : "reg-lic-new";
  return (
    <ActionForm action={saveLicence} className="gap-3">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {licence ? <input type="hidden" name="id" value={licence.id} /> : null}
      {licence?.item_ids.map((i) => (
        <input key={i} type="hidden" name="itemIds" value={i} />
      ))}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${p}-type`} label={t("licences.fields.type")}>
          <Select name="type" required defaultValue={licence?.type ?? "premises"}>
            {LICENCE_TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`licences.types.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-location`} label={t("licences.fields.property")}>
          <Select name="locationId" defaultValue={licence?.location_id ?? ""}>
            <option value="">{t("licences.wholeBusiness")}</option>
            {properties.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-ref`} label={t("licences.fields.reference")} optionalLabel={t("optional")}>
          <Input name="reference" maxLength={120} defaultValue={licence?.reference ?? ""} />
        </Field>
        <Field
          id={`${p}-auth`}
          label={t("licences.fields.authority")}
          optionalLabel={t("optional")}
        >
          <Input
            name="issuingAuthority"
            maxLength={200}
            defaultValue={licence?.issuing_authority ?? ""}
          />
        </Field>
        <Field id={`${p}-holder`} label={t("licences.fields.holder")} optionalLabel={t("optional")}>
          <Select name="holderMembershipId" defaultValue={licence?.holder_membership_id ?? ""}>
            <option value="">{t("licences.noHolder")}</option>
            {people.map((x) => (
              <option key={x.membershipId} value={x.membershipId}>
                {x.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id={`${p}-holdername`}
          label={t("licences.fields.holderName")}
          hint={t("licences.fields.holderNameHint")}
          optionalLabel={t("optional")}
        >
          <Input name="holderName" maxLength={200} defaultValue={licence?.holder_name ?? ""} />
        </Field>
        <Field
          id={`${p}-granted`}
          label={t("licences.fields.granted")}
          optionalLabel={t("optional")}
        >
          <Input name="grantedOn" type="date" defaultValue={licence?.granted_on ?? ""} />
        </Field>
        <Field
          id={`${p}-expires`}
          label={t("licences.fields.expires")}
          hint={t("licences.fields.expiresHint")}
          optionalLabel={t("optional")}
        >
          <Input name="expiresOn" type="date" defaultValue={licence?.expires_on ?? ""} />
        </Field>
        <Field id={`${p}-next`} label={t("licences.fields.nextDate")} optionalLabel={t("optional")}>
          <Input name="nextDateOn" type="date" defaultValue={licence?.next_date_on ?? ""} />
        </Field>
        <Field id={`${p}-nextkind`} label={t("licences.fields.nextDateKind")}>
          <Select name="nextDateKind" defaultValue={licence?.next_date_kind ?? ""}>
            <option value="">{t("licences.noNextDate")}</option>
            <option value="fee">{t("licences.nextKinds.fee")}</option>
            <option value="renewal">{t("licences.nextKinds.renewal")}</option>
          </Select>
        </Field>
        <Field id={`${p}-status`} label={t("licences.fields.status")}>
          <Select name="status" defaultValue={licence?.status ?? "active"}>
            {LICENCE_STATUSES.map((x) => (
              <option key={x} value={x}>
                {t(`licences.statuses.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field id={`${p}-notes`} label={t("licences.fields.notes")} optionalLabel={t("optional")}>
        <Textarea name="notes" maxLength={2000} rows={3} defaultValue={licence?.notes ?? ""} />
      </Field>
      <SubmitButton className="self-start">
        {licence ? t("licences.save") : t("licences.add")}
      </SubmitButton>
    </ActionForm>
  );
}
