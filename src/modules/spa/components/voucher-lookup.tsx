"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useTranslations } from "next-intl";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { lookupVoucherAction } from "../actions";

type Found = {
  kind: "value" | "treatment";
  balance_pence: number;
  expires_on: string;
  status: "active" | "void" | "used";
  treatment_id: string | null;
};

/** Checks a voucher's balance and expiry before booking with it. The server checks spa.book. */
export function VoucherLookup({
  orgSlug,
  today,
  treatmentNames,
}: {
  orgSlug: string;
  today: string;
  treatmentNames: Record<string, string>;
}) {
  const t = useTranslations("spa.vouchers");
  const {
    state,
    formAction: action,
    formRef,
  } = useKeptForm(
    async (_: ActionResult, fd: FormData): Promise<ActionResult> => lookupVoucherAction({}, fd),
    {},
  );
  const found = state.status === "success" ? (state.data as Found | null) : null;
  const expired = found ? found.expires_on < today : false;
  return (
    <form ref={formRef} action={action} className="flex flex-col gap-4">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="w-full sm:max-w-sm">
          <Field id="spa-v-code" label={t("lookupTitle")} hint={t("lookupBody")}>
            <Input
              name="code"
              placeholder={t("code")}
              required
              maxLength={20}
              autoComplete="off"
              className="uppercase"
            />
          </Field>
        </div>
        <SubmitButton size="md" variant="secondary">
          {t("lookup")}
        </SubmitButton>
      </div>
      {state.status === "error" && state.message ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}
      {found ? (
        <Alert tone={found.status === "active" && !expired ? "success" : "warning"} key={state.at}>
          {[
            found.kind === "treatment"
              ? t("treatmentVoucher", {
                  treatment: treatmentNames[found.treatment_id ?? ""] ?? "",
                  balance: formatPence(found.balance_pence),
                })
              : t("valueVoucher", { balance: formatPence(found.balance_pence) }),
            t("expiresOn", { date: formatDate(found.expires_on) }),
            expired ? t("expired") : t(`statuses.${found.status}`),
          ].join(" · ")}
        </Alert>
      ) : null}
    </form>
  );
}
