import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Field, Input } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { BUSINESS_TYPES } from "@/core/modules";
import { LISTED_WIDGETS, recommendedWidgets, WIDGETS } from "@/core/widgets";
import { can, getWorkspace } from "@/core/tenancy";
import { SettingsTop } from "./_parts/settings-top";
import { Tick } from "./_parts/tick";
import { updateDashboardWidgets, updateOrganisation } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: t("nav.organisation") };
}

export default async function OrganisationSettingsPage({
  params,
}: PageProps<"/app/[orgSlug]/settings">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  const t = await getTranslations("settings");
  const tb = await getTranslations("businessTypes");
  const tw = await getTranslations("widgets");
  const tmod = await getTranslations("moduleNames");
  const org = workspace.organisation;
  const editable = can(workspace, "org.manage");

  const supabase = await createClient();
  const { data: templates } = await loaded(
    supabase.from("business_templates").select("business_type, dashboard_widgets, sort_order"),
  );
  const recommended = recommendedWidgets(org.business_types, templates ?? []);
  const current = new Set(org.dashboard_widgets);

  return (
    <div className="flex flex-col gap-6">
      <SettingsTop ws={workspace} title={t("nav.organisation")} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <TintBox
          heading="h2"
          title={t("organisation.title")}
          description={t("organisation.description")}
          tone="peach"
        >
          <BoxBody>
            <ActionForm action={updateOrganisation}>
              <input type="hidden" name="orgSlug" value={org.slug} />
              <Field id="org-name" label={t("organisation.name")}>
                <Input
                  name="name"
                  defaultValue={org.name}
                  required
                  maxLength={120}
                  disabled={!editable}
                />
              </Field>
              <dl className="flex flex-wrap items-baseline justify-between gap-x-6">
                <dt>{t("organisation.address")}</dt>
                <dd className="font-semibold break-all">/app/{org.slug}</dd>
              </dl>
              <fieldset disabled={!editable}>
                <legend className="mb-1 font-semibold">{t("organisation.businessTypes")}</legend>
                <div className="grid gap-x-6 sm:grid-cols-2">
                  {BUSINESS_TYPES.map((type) => (
                    <Tick
                      key={type}
                      name="businessTypes"
                      value={type}
                      label={tb(type)}
                      defaultChecked={org.business_types.includes(type)}
                    />
                  ))}
                </div>
              </fieldset>
              {editable ? <SubmitButton className="self-start">{t("save")}</SubmitButton> : null}
            </ActionForm>
          </BoxBody>
        </TintBox>

        {/* The business-wide choice. Home's own "Customise" is one person's, and it has no switch
            for "Getting started", so this stays (T5, checked 24/12/2026). */}
        <TintBox
          heading="h2"
          id="dashboard"
          title={t("dashboard.title")}
          description={t("dashboard.description")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <BoxBody>
            <ActionForm action={updateDashboardWidgets}>
              <input type="hidden" name="orgSlug" value={org.slug} />
              <fieldset disabled={!editable}>
                <legend className="sr-only">{t("dashboard.title")}</legend>
                {LISTED_WIDGETS.map((key) => {
                  const moduleKey = WIDGETS[key].module;
                  return (
                    <Tick
                      key={key}
                      name="widgets"
                      value={key}
                      label={tw(key)}
                      hint={[
                        moduleKey
                          ? t("dashboard.poweredBy", { module: tmod(moduleKey) })
                          : t("dashboard.core"),
                        recommended.includes(key) ? t("dashboard.recommended") : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      defaultChecked={key === "action_centre" || current.has(key)}
                      disabled={key === "action_centre"}
                    />
                  );
                })}
              </fieldset>
              {editable ? (
                <SubmitButton variant="secondary" className="self-start">
                  {t("save")}
                </SubmitButton>
              ) : null}
            </ActionForm>
            {editable ? (
              <ActionForm action={updateDashboardWidgets} hideSuccess>
                <input type="hidden" name="orgSlug" value={org.slug} />
                {recommended
                  .filter((w) => (LISTED_WIDGETS as readonly string[]).includes(w))
                  .map((w) => (
                    <input key={w} type="hidden" name="widgets" value={w} />
                  ))}
                <SubmitButton variant="secondary" className="self-start">
                  {t("dashboard.useRecommended")}
                </SubmitButton>
              </ActionForm>
            ) : null}
          </BoxBody>
        </TintBox>
      </div>
    </div>
  );
}
