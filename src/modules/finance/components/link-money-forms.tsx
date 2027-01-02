"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input } from "@/components/ui/form-controls";
import { saveLinkBank, saveLinkBills } from "../link-money-actions";
import type { CompanyLink } from "../links";
import { Choices } from "./setup-forms";

type At = { orgSlug: string; link: string; seen: string; name: string };

function Hidden({ orgSlug, link, seen }: Omit<At, "name">) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="link" value={link} />
      <input type="hidden" name="seen" value={seen} />
    </>
  );
}

export function BankSwitch({ on, name, ...at }: At & { on: boolean }) {
  const t = useTranslations("finance.links.money");
  return (
    <ActionForm action={saveLinkBank}>
      <Hidden {...at} />
      <input type="hidden" name="on" value={on ? "no" : "yes"} />
      {on ? null : <p className="text-muted-foreground text-sm">{t("bankOnHint")}</p>}
      <SubmitButton size="md" variant="secondary" className="self-start">
        {on ? t("bankOff") : t("bankOn")}
        <span className="sr-only">, {name}</span>
      </SubmitButton>
    </ActionForm>
  );
}

export function BillsPlace({
  place,
  from,
  today,
  name,
  ...at
}: At & { place: CompanyLink["bills_in"]; from: string | null; today: string }) {
  const t = useTranslations("finance.links.money");
  const [chosen, setChosen] = useState<string>(place);
  return (
    <ActionForm action={saveLinkBills}>
      <Hidden {...at} />
      <p className="font-medium">{t("billsWhich")}</p>
      <div
        className="contents"
        onChange={(e) => {
          const box = e.target as unknown as HTMLInputElement;
          if (box.name === "bills") setChosen(box.value);
        }}
      >
        <Choices
          name="bills"
          legend={`${t("billsWhich")} ${name}`}
          value={place}
          options={[
            { value: "taventra", label: t("inHub"), hint: t("inHubHint") },
            { value: "provider", label: t("inXero"), hint: t("inXeroHint") },
          ]}
        />
      </div>
      {chosen === "provider" ? (
        <Field id={`bills-from-${at.link}`} label={t("from")} hint={t("fromHint")}>
          <Input
            type="date"
            name="from"
            required
            className="max-w-56"
            defaultValue={from ?? `${today.slice(0, 7)}-01`}
          />
        </Field>
      ) : null}
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t("save")}
        <span className="sr-only">
          , {t("billsChange")}, {name}
        </span>
      </SubmitButton>
    </ActionForm>
  );
}
