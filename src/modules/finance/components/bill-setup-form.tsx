"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input, Label, Select } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { BillSetup } from "../bill-load";
import { saveBillSetup } from "../bill-setup-actions";
import type { RoleMay } from "../bill-setup-schema";
import { penceToInput } from "../money";
import { PoundsInput } from "./cost-fields";

const amountOf = (pence: number | null) => (pence === null ? "" : penceToInput(pence));

/** What one role may approve: nothing, up to an amount, or any amount. */
function RoleRow({ role }: { role: BillSetup["roles"][number] }) {
  const t = useTranslations("finance.bills.setup");
  const [may, setMay] = useState<RoleMay>(
    !role.allowed ? "no" : role.max_pence === null ? "any" : "upto",
  );
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
      <span className="min-w-0 flex-1 basis-40 font-semibold">{role.name}</span>
      {role.fixed ? (
        <span className="font-bold">{t("any")}</span>
      ) : (
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <Label htmlFor={`may-${role.id}`} className="sr-only">
            {t("mayOf", { role: role.name })}
          </Label>
          <Select
            id={`may-${role.id}`}
            name={`may:${role.id}`}
            value={may}
            onChange={(e) => setMay(e.target.value as RoleMay)}
            className="sm:w-44"
          >
            <option value="no">{t("no")}</option>
            <option value="upto">{t("upto")}</option>
            <option value="any">{t("any")}</option>
          </Select>
          {may === "upto" ? (
            <>
              <Label htmlFor={`upto-${role.id}`} className="sr-only">
                {t("uptoOf", { role: role.name })}
              </Label>
              <PoundsInput
                id={`upto-${role.id}`}
                name={`upto:${role.id}`}
                required
                placeholder="£"
                defaultValue={amountOf(role.max_pence)}
                className="sm:w-32"
              />
            </>
          ) : null}
        </div>
      )}
    </li>
  );
}

export function BillSetupForm({
  id,
  orgSlug,
  setup,
  today,
  senders,
}: {
  id: string;
  orgSlug: string;
  setup: BillSetup;
  today: string;
  /** The box about who can send a photo: nothing in it is saved here. */
  senders: React.ReactNode;
}) {
  const t = useTranslations("finance.bills.setup");
  const s = setup.settings;
  const [on, setOn] = useState(s.approve_from !== null);
  return (
    <ActionForm id={id} action={saveBillSetup} errorInView className="gap-5">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <TintBox heading="h2" tone="peach" title={t("who")} count={t("withVat")}>
            <ul className="divide-border border-border divide-y border-t">
              {setup.roles.map((r) => (
                <RoleRow key={r.id} role={r} />
              ))}
            </ul>
            <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm">
              {t("whoNote")}
            </p>
          </TintBox>
          <TintBox heading="h2" tone="mauve" title={t("checking")}>
            <BoxBody>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="bill-ask" label={t("askOver")} hint={t("askOverHint")}>
                  <PoundsInput name="askOver" defaultValue={amountOf(s.ask_over_pence)} />
                </Field>
                <Field id="bill-remind" label={t("remind")} hint={t("remindHint")}>
                  <Input
                    type="number"
                    name="remind"
                    inputMode="numeric"
                    min={1}
                    max={60}
                    required
                    defaultValue={s.remind_days}
                  />
                </Field>
              </div>
            </BoxBody>
          </TintBox>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <TintBox heading="h2" tone="cream" title={t("approval")}>
            <BoxBody>
              <div onChange={(e) => setOn((was) => onOf(e.target as HTMLInputElement, was))}>
                <CheckboxTile
                  name="on"
                  value="on"
                  label={t("on")}
                  hint={t("onHint")}
                  defaultChecked={s.approve_from !== null}
                />
              </div>
              {on ? (
                <>
                  <Field id="bill-from" label={t("from")} hint={t("fromHint")}>
                    <Input
                      type="date"
                      name="from"
                      required
                      defaultValue={s.approve_from ?? today}
                    />
                  </Field>
                  <CheckboxTile
                    name="needsPhoto"
                    value="on"
                    label={t("photo")}
                    hint={t("photoHint")}
                    defaultChecked={s.needs_photo}
                  />
                </>
              ) : null}
              <div className={on ? undefined : "hidden"}>
                <Field id="bill-small" label={t("small")} hint={t("smallHint")}>
                  <PoundsInput name="small" defaultValue={amountOf(s.small_pence)} />
                </Field>
              </div>
            </BoxBody>
          </TintBox>
          {senders}
        </div>
      </div>
      {/* On a phone the head of the page is far away from the last choice. */}
      <SubmitButton className="self-start lg:hidden">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

const onOf = (box: HTMLInputElement, was: boolean) => (box.name === "on" ? box.checked : was);
