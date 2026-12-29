import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { LEAVING_REASONS, type MemberDates } from "@/core/leaving";
import { setMemberDates } from "../actions";
import { Tick } from "./tick";

/**
 * Start date, last day and reason for leaving: the one form, used by the person's Leaving tab in
 * Settings and by Joiners and leavers.
 */
export async function MemberDatesForm({
  orgSlug,
  person,
  left,
}: {
  orgSlug: string;
  person: Pick<MemberDates, "membership_id" | "starts_on" | "ends_on" | "reason">;
  /** Access has ended already, so there is nothing to end now. */
  left: boolean;
}) {
  const t = await getTranslations("settings.people");
  return (
    <ActionForm action={setMemberDates}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="membershipId" value={person.membership_id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="member-starts-on" label={t("startDate")}>
          <Input type="date" name="startsOn" defaultValue={person.starts_on ?? ""} />
        </Field>
        <Field id="member-ends-on" label={t("endDate")} hint={t("endDateHint")}>
          <Input type="date" name="endsOn" defaultValue={person.ends_on ?? ""} />
        </Field>
        <Field id="member-leaving-reason" label={t("reasonLabel")} hint={t("reasonHint")}>
          <Select name="reason" defaultValue={person.reason ?? ""}>
            <option value="">{t("reasonChoose")}</option>
            {LEAVING_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(`leavingReasons.${r}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {!left ? <Tick name="endNow" value="yes" label={t("endNow")} /> : null}
      <SubmitButton className="self-start">{t("saveDates")}</SubmitButton>
    </ActionForm>
  );
}
