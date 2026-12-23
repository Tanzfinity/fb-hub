// Card payments set-up (spa.manage): connect the business's own Stripe account, then choose what
// online guests are asked for. Every rule is checked again in the database.
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import type { SpaSettings } from "../../data";
import { PAY_MODES, shownPayMode, type StripeState } from "../settings";
import { connectStripeAction, savePayAction } from "../setup-actions";

export async function PaySettings({
  orgSlug,
  locationId,
  settings: s,
  state,
  expired,
}: {
  orgSlug: string;
  locationId: string;
  settings: SpaSettings | null;
  state: StripeState;
  expired: boolean;
}) {
  const t = await getTranslations("spa.online.pay");
  const ids = (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
    </>
  );
  const button = { none: "connect", unfinished: "continue", ready: "check" } as const;
  return (
    <div className="flex flex-col gap-6">
      <Alert tone="warning" live={false}>
        {t("test")}
      </Alert>
      {expired ? <Alert tone="info">{t("expired")}</Alert> : null}
      <ActionForm action={connectStripeAction}>
        {ids}
        <p className="text-sm font-semibold">{t(`states.${state}`)}</p>
        <SubmitButton
          size="md"
          variant={state === "ready" ? "secondary" : "primary"}
          className="self-start"
        >
          {t(button[state])}
        </SubmitButton>
        {state === "ready" ? null : (
          <p className="text-muted-foreground text-sm">{t("connectHint")}</p>
        )}
      </ActionForm>
      {state === "ready" || (s && s.online_pay !== "none") ? (
        <ActionForm action={savePayAction}>
          {ids}
          {state === "ready" && !s?.online_pay_set_at ? (
            <Alert tone="info" live={false}>
              {t("suggested")}
            </Alert>
          ) : null}
          <Field id="spa-pay-mode" label={t("ask")} hint={t("acceptHint")}>
            <Select name="mode" defaultValue={shownPayMode(state, s)}>
              {PAY_MODES.map((m) => (
                <option key={m} value={m}>
                  {t(`modes.${m}`)}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="spa-pay-deposit" label={t("deposit")} hint={t("depositHint")}>
              <Input
                type="number"
                name="depositPercent"
                required
                min={1}
                max={100}
                defaultValue={s?.online_deposit_percent ?? 25}
              />
            </Field>
            <Field id="spa-pay-fee" label={t("fee")} hint={t("feeHint")}>
              <Input
                type="number"
                name="feePercent"
                required
                min={0}
                max={50}
                defaultValue={s?.online_fee_percent ?? 50}
              />
            </Field>
          </div>
          <SubmitButton size="md" className="self-start">
            {t("save")}
          </SubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}
