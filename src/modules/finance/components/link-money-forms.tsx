"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { saveLinkMoney, sortAccounts } from "../link-money-actions";
import type { AccountsToSort } from "../link-money";
import type { CompanyLink } from "../links";
import { Choices } from "./setup-forms";

/** Once for each account that was typed: the same one as in Xero, or not. All at once, because one account can't be two. */
export function SortAccountsForm({
  orgSlug,
  sort,
  name,
}: {
  orgSlug: string;
  sort: AccountsToSort;
  name: string;
}) {
  const t = useTranslations("finance.links.money.sort");
  return (
    <ActionForm action={sortAccounts} className="gap-4">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="company" value={sort.company} />
      {sort.accounts.map((a) => (
        <Field key={a.id} id={`is-${a.id}`} label={a.name} hint={a.gone ? t("gone") : undefined}>
          <Select name={`is_${a.id}`} required defaultValue="">
            <option value="" disabled>
              {t("pick")}
            </option>
            {sort.there.map((x) => (
              <option key={x.id} value={x.id}>
                {t("same", { name: x.name })}
              </option>
            ))}
            <option value="not">{t("not")}</option>
            <option value="closed">{t("closed")}</option>
          </Select>
        </Field>
      ))}
      <SubmitButton size="md" className="self-start">
        {t("save")}
        <span className="sr-only">, {name}</span>
      </SubmitButton>
    </ActionForm>
  );
}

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
