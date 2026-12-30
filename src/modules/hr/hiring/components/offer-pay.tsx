"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input } from "@/components/ui/form-controls";
import { FactRows } from "@/components/ui/open-row";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { decideOffer } from "../actions";
import { approvedAs, payRange, type ApprovedPay, type WaitingOffer } from "../shared";

/** "£14.20 to £16.50 an hour (£16.50 is about £34,320.00 a year at 40 hours a week)". */
export function useApprovedPay() {
  const t = useTranslations("hr.hiring");
  return (approved: ApprovedPay, hours?: number | null, per?: "hour" | "year") => {
    if (!approved) return t("offer.nothingApproved");
    const pay = t(`pay.${approved.per}`, {
      pay: payRange({ pay_from_pence: approved.from, pay_to_pence: approved.to, pay_per: null })!,
    });
    const other = per ? approvedAs(approved, hours, per) : null;
    return other === null || !per
      ? pay
      : t("offer.asOther", {
          pay,
          other: t(`pay.${per}`, { pay: formatPence(other) }),
          hours: hours ?? 0,
        });
  };
}

/** An offer above the approved pay, on the vacancies page: the two amounts side by side, and the answer. */
export function OfferToApprove({ orgSlug, offer }: { orgSlug: string; offer: WaitingOffer }) {
  const t = useTranslations("hr.hiring");
  const approved = useApprovedPay();
  return (
    <section aria-labelledby={`offer-${offer.id}`} className="flex flex-col gap-3">
      <h3 id={`offer-${offer.id}`} className="font-semibold">
        {t("offer.toApprove")}
      </h3>
      <FactRows
        phoneFit
        facts={[
          {
            label: t("offer.offered"),
            value: t(`pay.${offer.pay_per}`, { pay: formatPence(offer.pay_pence) }),
          },
          {
            label: t("offer.approvedPay"),
            value: approved(offer.approved, offer.hours, offer.pay_per),
          },
          { label: t("offer.starts"), value: formatDate(offer.starts_on) },
          offer.asked_by ? { label: t("offer.writtenBy"), value: offer.asked_by } : null,
        ]}
      />
      {offer.can_decide ? (
        <ActionForm action={decideOffer} className="md:max-w-3xl">
          <input type="hidden" name="orgSlug" value={orgSlug} />
          <input type="hidden" name="id" value={offer.id} />
          <input type="hidden" name="seen" value={offer.version} />
          <Field
            id={`offer-note-${offer.id}`}
            label={t("vacancies.decideNote")}
            hint={t("vacancies.decideHint")}
          >
            <Input name="note" maxLength={500} />
          </Field>
          <div className="flex flex-wrap gap-3">
            <SubmitButton name="answer" value="yes">
              {t("offer.approve")}
            </SubmitButton>
            <SubmitButton name="answer" value="no" variant="secondary">
              {t("vacancies.sendBack")}
            </SubmitButton>
          </div>
        </ActionForm>
      ) : (
        <p className="text-muted-foreground text-sm">{t("offer.mine")}</p>
      )}
    </section>
  );
}

/** The approved pay as words inside a server page. */
export function ApprovedPayText({
  approved,
  hours,
  per,
}: {
  approved: ApprovedPay;
  hours?: number | null;
  per?: "hour" | "year";
}) {
  return useApprovedPay()(approved, hours, per);
}
