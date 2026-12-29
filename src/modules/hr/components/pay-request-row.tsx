import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { FactRows, OpenRow } from "@/components/ui/open-row";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { changePay, decidePay, withdrawPay } from "../pay-request-actions";
import type { PayRequest } from "../pay-groups";

type T = ReturnType<typeof useTranslations<"hr.payBands">>;
export const ratePhrase = (t: T, pence: number, type: "hourly" | "salary" | null) =>
  t(type === "salary" ? "perYear" : "perHour", { amount: formatPence(pence) });

const rateWords = (t: T, r: PayRequest) =>
  r.now && r.now.pay_type === r.pay_type
    ? t("rateChange", {
        old: formatPence(r.now.pence),
        new: ratePhrase(t, r.pence, r.pay_type),
        date: formatDate(r.from),
      })
    : t("rateNew", { new: ratePhrase(t, r.pence, r.pay_type), date: formatDate(r.from) });

/** An open bonus or pay change: what is asked, and what this reader can do with it. */
export function PayRequestRow({
  r,
  orgSlug,
  base,
}: {
  r: PayRequest;
  orgSlug: string;
  base: string;
}) {
  const t = useTranslations("hr.payBands");
  const tw = useTranslations("hr.checks");
  const bonus = r.kind === "bonus";
  const who =
    r.state === "sent_back"
      ? t("sentBack", { note: r.note ?? "" })
      : r.can_decide
        ? t("youDecide")
        : r.about_me
          ? t("aboutYou")
          : r.asked_by_me
            ? t("notYours")
            : t("other");
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={r.id} />
      <input type="hidden" name="version" value={r.version} />
    </>
  );
  return (
    <OpenRow
      phoneFit
      title={r.name}
      meta={
        <>
          {bonus ? r.reason : rateWords(t, r)}
          <br />
          {t("askedBy", { name: r.asked_by ?? t("someone"), date: formatDate(r.asked_at) })} · {who}
        </>
      }
      word={formatPence(r.pence)}
    >
      <div className="flex flex-col gap-5">
        <FactRows
          phoneFit
          className="-mx-5 border-t-0"
          facts={[
            bonus ? null : { label: t("reason"), value: r.reason },
            bonus ? { label: t("from"), value: formatDate(r.from) } : null,
            r.now && !bonus
              ? { label: t("nowLabel"), value: ratePhrase(t, r.now.pence, r.now.pay_type) }
              : null,
            r.band
              ? { label: t("bandCol"), value: t(`band.${r.band}`), alert: r.band !== "inside" }
              : null,
          ]}
        />
        {r.minimum ? (
          <Alert tone="warning" live={false}>
            {t("minimum")}:{" "}
            {tw(r.minimum.check, {
              minimum: formatPence(r.minimum.minimum_pence),
              date: formatDate(r.from),
            })}
          </Alert>
        ) : null}
        {r.nobody ? (
          <Alert tone="info" live={false}>
            {r.nobody.length ? t("nobody", { names: r.nobody.join(", ") }) : t("nobodyAtAll")}
          </Alert>
        ) : null}
        {r.can_decide ? (
          <ActionForm action={decidePay} className="md:max-w-xl">
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="request" value={`${r.id}:${r.version}`} />
            <Field id={`decision-${r.id}`} label={t("decision")}>
              <Select name="decision" defaultValue="approve">
                <option value="approve">{t("approve")}</option>
                <option value="send_back">{t("sendBack")}</option>
                <option value="refuse">{t("refuse")}</option>
              </Select>
            </Field>
            <Field id={`note-${r.id}`} label={t("note")} hint={t("noteHint")}>
              <Input name="note" maxLength={300} />
            </Field>
            <SubmitButton className="self-start max-md:w-full">{t("answer")}</SubmitButton>
          </ActionForm>
        ) : null}
        {r.can_change ? (
          <section className="border-border -mx-5 flex flex-col gap-4 border-t px-5 pt-4">
            <h3 className="font-semibold">{t("changeTitle")}</h3>
            <ActionForm action={changePay} className="md:max-w-xl">
              {hidden}
              <Field id={`amount-${r.id}`} label={bonus ? t("amount") : t("newRate")}>
                <Input
                  name="amount"
                  inputMode="decimal"
                  required
                  maxLength={15}
                  defaultValue={(r.pence / 100).toFixed(2)}
                />
              </Field>
              <Field id={`from-${r.id}`} label={bonus ? t("from") : t("starts")}>
                <Input type="date" name="from" required defaultValue={r.from} />
              </Field>
              <Field id={`reason-${r.id}`} label={t("reason")} hint={t("reasonHint")}>
                <Input
                  name="reason"
                  required
                  minLength={3}
                  maxLength={300}
                  defaultValue={r.reason}
                />
              </Field>
              <SubmitButton variant="secondary" className="self-start max-md:w-full">
                {t("change")}
              </SubmitButton>
            </ActionForm>
            <ActionForm action={withdrawPay}>
              {hidden}
              <SubmitButton variant="secondary" className="self-start max-md:w-full">
                {t("withdraw")}
              </SubmitButton>
            </ActionForm>
          </section>
        ) : null}
        {bonus ? null : (
          <a
            href={`${base}/staff/${r.membership_id}?tab=pay`}
            className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
          >
            {t("openPerson")}
          </a>
        )}
      </div>
    </OpenRow>
  );
}

export { rateWords };
