"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { PAY_TYPES, type CloseSetup, type Till } from "../close";
import { saveCloseSetup, saveTill } from "../close-actions";
import { penceToInput } from "../money";
import { PoundsInput } from "./cost-fields";
import { Choices } from "./setup-forms";

type Where = { orgSlug: string; location: string };
type Asked = Where & { settings: CloseSetup["settings"] };

function Question({
  orgSlug,
  location,
  what,
  children,
}: Where & { what: string; children: React.ReactNode }) {
  const t = useTranslations("finance.close.setup");
  return (
    <ActionForm action={saveCloseSetup} className="max-w-2xl gap-4">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="location" value={location} />
      <input type="hidden" name="what" value={what} />
      {children}
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

export function UseForm({ settings, today, ...at }: Asked & { today: string }) {
  const t = useTranslations("finance.close.setup.use");
  const [on, setOn] = useState(settings.from_day !== null);
  return (
    <Question {...at} what="use">
      <div
        onChange={(e) => {
          const box = e.target as HTMLInputElement;
          if (box.name === "use") setOn(box.value === "yes");
        }}
      >
        <Choices
          name="use"
          legend={t("title")}
          value={settings.from_day ? "yes" : "no"}
          options={[
            { value: "yes", label: t("yes"), hint: t("yesHint") },
            { value: "no", label: t("no"), hint: t("noHint") },
          ]}
        />
      </div>
      {on ? (
        <div className="max-w-sm">
          <Field id="close-from" label={t("from")} hint={t("fromHint")}>
            <Input type="date" name="from" required defaultValue={settings.from_day ?? today} />
          </Field>
        </div>
      ) : null}
    </Question>
  );
}

export function SecondForm({ settings, ...at }: Asked) {
  const t = useTranslations("finance.close.setup.second");
  return (
    <Question {...at} what="second">
      <Choices
        name="second"
        legend={t("title")}
        value={settings.second_person ? "yes" : "no"}
        options={[
          { value: "yes", label: t("yes"), hint: t("yesHint") },
          { value: "no", label: t("no"), hint: t("noHint") },
        ]}
      />
    </Question>
  );
}

export function HideForm({ settings, ...at }: Asked) {
  const t = useTranslations("finance.close.setup.hide");
  return (
    <Question {...at} what="hide">
      <Choices
        name="hide"
        legend={t("title")}
        value={settings.hide_report ? "yes" : "no"}
        options={[
          { value: "yes", label: t("yes"), hint: t("yesHint") },
          { value: "no", label: t("no"), hint: t("noHint") },
        ]}
      />
    </Question>
  );
}

export function ReasonForm({ settings, ...at }: Asked) {
  const t = useTranslations("finance.close.setup.reason");
  return (
    <Question {...at} what="reason">
      <div className="max-w-sm">
        <Field id="close-over" label={t("over")} hint={t("overHint")}>
          <PoundsInput
            name="over"
            defaultValue={
              settings.reason_over_pence ? penceToInput(settings.reason_over_pence) : ""
            }
          />
        </Field>
      </div>
    </Question>
  );
}

export function TypesForm({ settings, ...at }: Asked) {
  const t = useTranslations("finance.close.setup.types");
  const names = useTranslations("finance.close.payTypes");
  return (
    <Question {...at} what="types">
      <fieldset>
        <legend className="mb-3">{t("hint")}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {PAY_TYPES.map((k) => (
            <CheckboxTile
              key={k}
              name={k}
              value="on"
              label={names(k)}
              defaultChecked={settings.pay_types.includes(k)}
            />
          ))}
        </div>
      </fieldset>
    </Question>
  );
}

export function WindowForm({ settings, ...at }: Asked) {
  const t = useTranslations("finance.close.setup.window");
  return (
    <Question {...at} what="window">
      <div className="max-w-sm">
        <Field id="close-window" label={t("days")} hint={t("daysHint")}>
          <Select name="window" defaultValue={settings.count_window_days}>
            {Array.from({ length: 8 }, (_, n) => (
              <option key={n} value={n}>
                {t("word", { n })}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Question>
  );
}

export function TillForm({ orgSlug, location, till }: Where & { till?: Till }) {
  const t = useTranslations("finance.close.setup.tills");
  const id = `till-${till?.id ?? "new"}`;
  return (
    <ActionForm action={saveTill} className="max-w-2xl">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="location" value={location} />
      <input type="hidden" name="id" value={till?.id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-name`} label={t("name")} hint={till ? undefined : t("nameHint")}>
          <Input
            name="name"
            required
            minLength={2}
            maxLength={60}
            autoComplete="off"
            defaultValue={till?.name}
          />
        </Field>
        <Field id={`${id}-float`} label={t("float")} hint={t("floatHint")}>
          <PoundsInput
            name="float"
            defaultValue={till?.float_pence ? penceToInput(till.float_pence) : ""}
          />
        </Field>
      </div>
      <SubmitButton variant="secondary" className="self-start">
        {till ? t("save") : t("add")}
      </SubmitButton>
    </ActionForm>
  );
}

/** A till that is not used any more, or one that comes back. Its counts stay either way. */
export function PutAwayForm({ orgSlug, location, till }: Where & { till: Till }) {
  const t = useTranslations("finance.close.setup.tills");
  return (
    <ActionForm action={saveTill}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="location" value={location} />
      <input type="hidden" name="id" value={till.id} />
      <input type="hidden" name="name" value={till.name} />
      <input type="hidden" name="float" value={penceToInput(till.float_pence)} />
      {till.archived ? null : <input type="hidden" name="archived" value="1" />}
      <p>{till.archived ? t("backBody") : t("awayBody")}</p>
      <SubmitButton variant="secondary" className="self-start">
        {till.archived ? t("back") : t("away")}
      </SubmitButton>
    </ActionForm>
  );
}
