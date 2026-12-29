import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import {
  addOnboardingStep,
  addSuggestedOnboardingSteps,
  archiveOnboardingStep,
} from "@/modules/staff/actions";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("staff");
  return { title: t("tabs.onboarding") };
}

export default async function OnboardingStepsPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/onboarding">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  if (!can(ws, "staff.manage")) notFound();
  const t = await getTranslations("staff");
  const slug = ws.organisation.slug;

  const supabase = await createClient();
  const { data: steps } = await loaded(
    supabase
      .from("onboarding_steps")
      .select("id, title")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("position"),
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("onboarding.stepsTitle")}
        description={t("onboarding.stepsDescription")}
      />
      <WorkforceTabs ws={ws} />
      <Card>
        <CardHeader>
          <CardTitle>{t("onboarding.title")}</CardTitle>
          <CardDescription>
            {t("onboarding.legalNote")}
            {ws.enabledModules.has("hr_pay") ? ` ${t("onboarding.documentsNote")}` : null}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {steps?.length ? (
            <ol className="divide-border flex flex-col divide-y">
              {steps.map((s, i) => (
                <li key={s.id} className="flex items-center gap-3 py-1">
                  <span className="text-muted-foreground w-6 tabular-nums">{i + 1}.</span>
                  <span className="flex-1">{s.title}</span>
                  <ActionForm action={archiveOnboardingStep}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="stepId" value={s.id} />
                    <SubmitButton
                      size="md"
                      variant="ghost"
                      aria-label={t("onboarding.remove", { title: s.title })}
                    >
                      {t("skills.removeButton")}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground text-sm">{t("onboarding.none")}</p>
          )}
          <ActionForm action={addOnboardingStep} className="sm:flex-row sm:items-end">
            <input type="hidden" name="orgSlug" value={slug} />
            <div className="flex-1">
              <Field id="step-title" label={t("onboarding.newStep")}>
                <Input
                  name="title"
                  required
                  minLength={2}
                  maxLength={120}
                  placeholder={t("onboarding.newStepPlaceholder")}
                />
              </Field>
            </div>
            <SubmitButton>{t("onboarding.addStep")}</SubmitButton>
          </ActionForm>
          <ActionForm action={addSuggestedOnboardingSteps}>
            <input type="hidden" name="orgSlug" value={slug} />
            <SubmitButton variant="secondary" className="self-start">
              {t("onboarding.addSuggested")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
