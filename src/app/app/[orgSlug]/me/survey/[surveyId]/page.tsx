import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/ui/feedback";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { assertLoaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { SurveyForm } from "@/modules/hr/listening/components/survey-form";
import type { Survey } from "@/modules/hr/listening/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.listening.survey");
  return { title: t("title") };
}

const NOT_PROMISED = ["words", "same", "database", "logs"] as const;

/** A survey for somebody who was asked (drawing 5, middle). */
export default async function SurveyPage({
  params,
}: PageProps<"/app/[orgSlug]/me/survey/[surveyId]">) {
  const { orgSlug, surveyId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  if (!uuidSchema.safeParse(surveyId).success) notFound();
  const t = await getTranslations("hr.listening.survey");
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const result = await supabase.rpc("hr_survey", { p_survey: surveyId });
  if (result.error?.code === "P0002") notFound();
  assertLoaded(result);
  const survey = result.data as unknown as Survey;
  return (
    <div className="flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        back={{ href: `/app/${slug}/me`, label: t("back") }}
        title={survey.title}
        description={survey.state === "open" ? t("oneMinute") : undefined}
      />
      {survey.state === "open" ? (
        <SurveyForm orgSlug={slug} survey={survey} />
      ) : (
        <EmptyState title={t(survey.state)} body={t(`${survey.state}Hint`)} />
      )}
      <TintBox heading="h2" tone="cream" title={t("truth.title")}>
        <OpenRows>
          <OpenRow title={t("truth.kept")}>
            <p>{t("truth.keptHint", { least: survey.least })}</p>
          </OpenRow>
          <OpenRow title={t("truth.not")}>
            <ul className="flex list-disc flex-col gap-2 pl-5">
              {NOT_PROMISED.map((k) => (
                <li key={k}>{t(`truth.${k}`)}</li>
              ))}
            </ul>
          </OpenRow>
        </OpenRows>
      </TintBox>
    </div>
  );
}
