"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Select } from "@/components/ui/form-controls";
import { saveSetupStep } from "../actions";
import { penceToInput } from "../money";
import { SITE_PROFIT, type FinanceSetup } from "../setup";
import { VIEWS } from "../views";
import { PoundsInput } from "./cost-fields";

const LEGEND = "mb-1 text-base font-bold";

/** What the first screens list, what counts as the manager's own profit, and which screen a role opens on. */
export function OverviewForm({
  orgSlug,
  settings,
  roles,
}: {
  orgSlug: string;
  settings: FinanceSetup["settings"];
  /** The roles that can open Finance. */
  roles: { id: string; name: string }[];
}) {
  const t = useTranslations("finance.setup.overview");
  const ts = useTranslations("finance.setup");
  const tv = useTranslations("finance.dash.views");
  return (
    <ActionForm action={saveSetupStep} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="step" value="overview" />
      <div className="max-w-sm">
        <Field id="setup-needs" label={t("needsFrom")} hint={t("needsFromHint")}>
          <PoundsInput
            name="needsFrom"
            required
            defaultValue={penceToInput(settings.needs_you_from_pence)}
          />
        </Field>
      </div>
      <fieldset>
        <legend className={LEGEND}>{t("leavesOut")}</legend>
        <p className="text-muted-foreground mb-3 text-sm">{t("leavesOutHint")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {SITE_PROFIT.map((k) => (
            <CheckboxTile
              key={k}
              name={k}
              value="on"
              label={t(k)}
              hint={t(`${k}Hint`)}
              defaultChecked={settings.site_profit_leaves_out.includes(k)}
            />
          ))}
        </div>
      </fieldset>
      {roles.length ? (
        <fieldset>
          <legend className={LEGEND}>{t("views")}</legend>
          <p className="text-muted-foreground mb-3 text-sm">{t("viewsHint")}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {roles.map((r) => (
              <Field key={r.id} id={`setup-view-${r.id}`} label={r.name}>
                <Select name={`view:${r.id}`} defaultValue={settings.first_views[r.id] ?? ""}>
                  <option value="">{t("usual")}</option>
                  {VIEWS.map((v) => (
                    <option key={v} value={v}>
                      {tv(v)}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
        </fieldset>
      ) : null}
      <SubmitButton className="self-start">{ts("save")}</SubmitButton>
    </ActionForm>
  );
}
