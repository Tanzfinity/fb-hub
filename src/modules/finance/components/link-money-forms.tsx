"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input } from "@/components/ui/form-controls";
import { saveLinkMoney } from "../link-money-actions";
import type { CompanyLink } from "../links";
import { Choices } from "./setup-forms";

/** Both choices in one form: what is switched on is read at once, and Xero is not read twice within minutes. */
export function LinkMoneyForm({
  orgSlug,
  link,
  name,
  today,
}: {
  orgSlug: string;
  link: CompanyLink;
  name: string;
  today: string;
}) {
  const t = useTranslations("finance.links.money");
  const [chosen, setChosen] = useState<string>(link.bills_in);
  const bank = link.reads_bank ? "yes" : "no";
  return (
    <ActionForm action={saveLinkMoney} className="gap-5">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="link" value={link.id} />
      <input type="hidden" name="seen" value={link.seen} />
      <input type="hidden" name="bankWas" value={bank} />
      <input type="hidden" name="billsWas" value={link.bills_in} />
      <input type="hidden" name="fromWas" value={link.bills_from ?? ""} />
      <div className="flex flex-col gap-2">
        <p className="font-medium">{t("bankWhich")}</p>
        <Choices
          name="bank"
          legend={`${t("bankWhich")} ${name}`}
          value={bank}
          options={[
            { value: "no", label: t("bankHere"), hint: t("bankHereHint") },
            { value: "yes", label: t("bankThere"), hint: t("bankThereHint") },
          ]}
        />
        {link.reads_bank ? null : <p className="text-muted-foreground text-sm">{t("bankFirst")}</p>}
      </div>
      <div
        className="flex flex-col gap-2"
        onChange={(e) => {
          const box = e.target as unknown as HTMLInputElement;
          if (box.name === "bills") setChosen(box.value);
        }}
      >
        <p className="font-medium">{t("billsWhich")}</p>
        <Choices
          name="bills"
          legend={`${t("billsWhich")} ${name}`}
          value={link.bills_in}
          options={[
            { value: "taventra", label: t("inHub"), hint: t("inHubHint") },
            { value: "provider", label: t("inXero"), hint: t("inXeroHint") },
          ]}
        />
      </div>
      {chosen === "provider" ? (
        <Field id={`bills-from-${link.id}`} label={t("from")} hint={t("fromHint")}>
          <Input
            type="date"
            name="from"
            required
            className="max-w-56"
            defaultValue={link.bills_from ?? `${today.slice(0, 7)}-01`}
          />
        </Field>
      ) : null}
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t("save")}
        <span className="sr-only">
          , {t("title")}, {name}
        </span>
      </SubmitButton>
    </ActionForm>
  );
}
