import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, isShowcase } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { HelpLines } from "@/modules/hr/cases/components/help-lines";
import { LeavePage } from "@/modules/hr/cases/components/leave-page";
import { MyReports, ReadWithCode } from "@/modules/hr/cases/components/report-thread";
import { SpeakUpForm } from "@/modules/hr/cases/components/speak-up-form";
import type { ReadersAnswer, Report } from "@/modules/hr/cases/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.speakUp");
  return { title: t("title") };
}

const NOT_PROMISED = ["tell", "ask", "words", "logs"] as const;

/**
 * Speak up (drawing 3): any member of the business, whatever their role or department. The database
 * decides who can read a report and shows this person only their own. No module check: HR & Pay can
 * be off for a department and the page still has to open.
 */
export default async function SpeakUpPage({ params }: PageProps<"/app/[orgSlug]/me/speak-up">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("hr.speakUp");
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const { current, properties } = await getCurrentProperty(ws);
  const place = current ?? properties[0];
  const [readers, mine, team] = await Promise.all([
    supabase.rpc("hr_speak_up_readers", {
      p_org: ws.organisation.id,
      p_about: null,
      p_location: place?.id ?? null,
    }),
    supabase.rpc("hr_my_reports", { p_org: ws.organisation.id }),
    listTeam(ws),
  ]);
  const answer = readers.data as ReadersAnswer | null;
  const reports = (mine.data ?? []) as Report[];

  return (
    <div className="flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        back={{ href: `/app/${slug}/me`, label: t("back") }}
        title={t("title")}
        description={t("description")}
        actions={<LeavePage href={`/app/${slug}${ws.enabledModules.has("rota") ? "/rota" : ""}`} />}
      />
      {isShowcase(ws) ? (
        <div data-demo-banner>
          <Alert tone="info" live={false}>
            {t("demoNote")}
          </Alert>
        </div>
      ) : null}
      <p>{t("notAskHr")}</p>
      {readers.error || mine.error ? <Alert tone="danger">{t("failed")}</Alert> : null}
      {answer?.on && place ? (
        <SpeakUpForm
          orgSlug={slug}
          first={answer}
          defaultLocationId={place.id}
          locations={properties.map(({ id, name }) => ({ id, name }))}
          colleagues={team
            .filter((m) => m.userId !== ws.user.id)
            .map((m) => ({ userId: m.userId, name: m.name, role: m.roleName }))}
        />
      ) : answer ? (
        <EmptyState title={t("off")} body={t("offHint")} />
      ) : null}
      <TintBox heading="h2" tone="cream" title={t("help.title")}>
        <BoxBody>
          <HelpLines name={answer?.outside_name ?? null} phone={answer?.outside_phone ?? null} />
        </BoxBody>
        <OpenRows>
          <OpenRow title={t("truth.title")}>
            <ul className="flex list-disc flex-col gap-2 pl-5">
              {NOT_PROMISED.map((k) => (
                <li key={k}>{t(`truth.${k}`)}</li>
              ))}
            </ul>
          </OpenRow>
        </OpenRows>
      </TintBox>
      {reports.length ? (
        <MyReports orgSlug={slug} reports={reports} readers={answer?.readers ?? []} />
      ) : null}
      {answer ? <ReadWithCode orgSlug={slug} readers={answer.readers} /> : null}
    </div>
  );
}
