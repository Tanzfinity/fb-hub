import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { ForbiddenError } from "@/core/permissions";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { savePrefs } from "@/modules/regulatory/actions";
import { REG_CATEGORIES } from "@/modules/regulatory/categories";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("regulatory");
  return { title: t("settings.title") };
}

/** The person's own Regulatory Intelligence choices: areas, weekly summary, in-force reminders. */
export default async function RegulatorySettingsPage({
  params,
}: PageProps<"/app/[orgSlug]/regulatory/settings">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "regulatory_intelligence");
  if (!can(ws, "regulatory.view")) throw new ForbiddenError("regulatory.view");
  const t = await getTranslations("regulatory");
  const supabase = await createClient();
  const { data } = await loaded(
    supabase
      .from("reg_notification_prefs")
      .select("categories, digest, effective_reminders")
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
  const chosen = new Set(data?.categories ?? []);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("settings.title")}
        description={t("settings.description")}
        back={{ href: `/app/${ws.organisation.slug}/regulatory`, label: t("workspace.back") }}
      />
      <TintBox heading="h2" tone="peach" title={t("settings.link")}>
        <BoxBody>
          <ActionForm action={savePrefs}>
            <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-2 text-sm font-semibold">{t("settings.categories")}</legend>
              <div className="grid gap-x-6 sm:grid-cols-2">
                {REG_CATEGORIES.map((c) => (
                  <label key={c} className="inline-flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      name="categories"
                      value={c}
                      defaultChecked={chosen.has(c)}
                      className="accent-primary size-5"
                    />
                    {t(`categories.${c}`)}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="inline-flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                name="digest"
                defaultChecked={data?.digest ?? false}
                className="accent-primary size-5"
              />
              {t("settings.digest")}
            </label>
            <label className="inline-flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                name="effectiveReminders"
                defaultChecked={data?.effective_reminders ?? true}
                className="accent-primary size-5"
              />
              {t("settings.effectiveReminders")}
            </label>
            <SubmitButton className="self-start">{t("settings.save")}</SubmitButton>
          </ActionForm>
        </BoxBody>
      </TintBox>
    </div>
  );
}
