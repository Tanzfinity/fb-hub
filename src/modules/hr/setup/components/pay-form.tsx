"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Select } from "@/components/ui/form-controls";
import { savePayChoices } from "../actions";

/** Who agrees to pay changes, and who shares the tips. With an independent tronc there is no way to choose. */
export function PayForm({
  orgSlug,
  version,
  second,
  tipsBy,
  tipsWay,
  canEdit,
  canSwitch,
}: {
  orgSlug: string;
  version: number;
  second: boolean;
  tipsBy: string | null;
  tipsWay: string | null;
  canEdit: boolean;
  /** May switch the second person on and off. */
  canSwitch: boolean;
}) {
  const t = useTranslations("hr.setup.pay");
  const [by, setBy] = useState(tipsBy ?? "");
  return (
    <ActionForm action={savePayChoices}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="seen" value={version} />
      {canSwitch ? <input type="hidden" name="secondShown" value="1" /> : null}
      <CheckboxTile
        name="second"
        value="on"
        label={t("second")}
        hint={t("secondHint")}
        defaultChecked={second}
        disabled={!canSwitch}
        className="md:max-w-3xl"
      />
      <div className="grid gap-4 md:max-w-3xl md:grid-cols-2">
        <Field id="tips-by" label={t("tipsBy")} hint={by === "tronc" ? t("troncHint") : undefined}>
          <Select
            name="tipsBy"
            value={by}
            disabled={!canEdit}
            onChange={(e) => setBy(e.target.value)}
          >
            <option value="">{t("notYet")}</option>
            <option value="we">{t("we")}</option>
            <option value="tronc">{t("tronc")}</option>
          </Select>
        </Field>
        {by === "we" ? (
          <Field id="tips-way" label={t("tipsWay")} hint={t("wayHint")}>
            <Select name="tipsWay" defaultValue={tipsWay ?? "hours"} disabled={!canEdit}>
              {(["hours", "equal", "points"] as const).map((w) => (
                <option key={w} value={w}>
                  {t(`ways.${w}`)}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
      {canEdit ? (
        <SubmitButton className="self-start max-md:w-full">{t("save")}</SubmitButton>
      ) : null}
    </ActionForm>
  );
}
