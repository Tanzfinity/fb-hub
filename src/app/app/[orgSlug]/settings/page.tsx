import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { BUSINESS_TYPES } from "@/core/modules";
import { LISTED_WIDGETS, recommendedWidgets, WIDGETS } from "@/core/widgets";
import { can, getWorkspace } from "@/core/tenancy";
import { updateDashboardWidgets, updateOrganisation } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: t("title") };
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
  const { data: templates } = await supabase
    .from("business_templates")
    .select("business_type, dashboard_widgets, sort_order");
  const recommended = recommendedWidgets(org.business_types, templates ?? []);
  const current = new Set(org.dashboard_widgets);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{t("organisation.title")}</CardTitle>
          <CardDescription>{t("organisation.description")}</CardDescription>
        </CardHeader>
        <CardContent>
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
            <dl className="text-sm">
              <dt className="text-muted-foreground">{t("organisation.address")}</dt>
              <dd className="font-medium">/app/{org.slug}</dd>
            </dl>
            <fieldset className="flex flex-col gap-3" disabled={!editable}>
              <legend className="mb-1 text-sm font-medium">
                {t("organisation.businessTypes")}
              </legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {BUSINESS_TYPES.map((type) => (
                  <CheckboxTile
                    key={type}
                    name="businessTypes"
                    value={type}
                    label={tb(type)}
                    defaultChecked={org.business_types.includes(type)}
                  />
                ))}
              </div>
            </fieldset>
            {editable ? <SubmitButton>{t("save")}</SubmitButton> : null}
          </ActionForm>
        </CardContent>
      </Card>

      <Card id="dashboard" className="scroll-mt-24">
        <CardHeader>
          <CardTitle>{t("dashboard.title")}</CardTitle>
          <CardDescription>{t("dashboard.description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ActionForm action={updateDashboardWidgets}>
            <input type="hidden" name="orgSlug" value={org.slug} />
            <fieldset className="grid gap-2" disabled={!editable}>
              <legend className="sr-only">{t("dashboard.title")}</legend>
              {LISTED_WIDGETS.map((key) => {
                const moduleKey = WIDGETS[key].module;
                return (
                  <div key={key} className="relative">
                    <CheckboxTile
                      name="widgets"
                      value={key}
                      label={tw(key)}
                      hint={
                        moduleKey
                          ? t("dashboard.poweredBy", { module: tmod(moduleKey) })
                          : t("dashboard.core")
                      }
                      defaultChecked={key === "action_centre" || current.has(key)}
                      disabled={key === "action_centre"}
                      className="pr-32"
                    />
                    {recommended.includes(key) ? (
                      <Badge tone="accent" className="absolute top-1/2 right-3 -translate-y-1/2">
                        {t("dashboard.recommended")}
                      </Badge>
                    ) : null}
                  </div>
                );
              })}
            </fieldset>
            {editable ? <SubmitButton>{t("save")}</SubmitButton> : null}
          </ActionForm>
          {editable ? (
            <ActionForm action={updateDashboardWidgets} hideSuccess>
              <input type="hidden" name="orgSlug" value={org.slug} />
              {recommended
                .filter((w) => (LISTED_WIDGETS as readonly string[]).includes(w))
                .map((w) => (
                  <input key={w} type="hidden" name="widgets" value={w} />
                ))}
              <SubmitButton variant="secondary" size="md">
                {t("dashboard.useRecommended")}
              </SubmitButton>
            </ActionForm>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
