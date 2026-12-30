import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate, londonToday } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { endSurvey, takeBackSurvey } from "@/modules/hr/listening/actions";
import { ListeningHeader, PartOff } from "@/modules/hr/listening/components/listening-header";
import { SendSurveyForm } from "@/modules/hr/listening/components/send-survey-form";
import type { SurveyList } from "@/modules/hr/listening/shared";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.listening.titles");
  return { title: t("surveys") };
}

/** HR's surveys: how many had answered by last night, never who; results the day after the last day. */
export default async function SurveysPage({ params }: PageProps<"/app/[orgSlug]/staff/surveys">) {
  const { orgSlug } = await params;
  const ws = await getHrWorkspace(orgSlug);
  const t = await getTranslations("hr.listening.surveys");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const header = <ListeningHeader ws={ws} page="surveys" />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/surveys`} />
      </div>
    );
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("hr_surveys", { p_org: ws.organisation.id }));
  const list = data as unknown as SurveyList;
  const running = list.surveys.filter((s) => !s.finished);
  const over = list.surveys.filter((s) => s.finished);
  const today = londonToday();
  const hidden = (id: string) => (
    <>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="surveyId" value={id} />
    </>
  );
  return (
    <div className="flex flex-col gap-6">
      {header}
      <TintBox heading="h2" tone="peach" title={t("new")}>
        {list.on ? (
          <OpenRows>
            <OpenRow title={t("write")} meta={t("writeHint")}>
              <SendSurveyForm
                orgSlug={slug}
                written={list.written}
                least={list.least}
                places={list.places}
              />
            </OpenRow>
          </OpenRows>
        ) : (
          <BoxBody>
            <PartOff slug={slug} />
          </BoxBody>
        )}
      </TintBox>
      {running.length ? (
        <TintBox heading="h2" tone="mauve" title={t("running")} count={running.length}>
          <div className="divide-border border-border divide-y border-t">
            {running.map((s) => (
              <ActionRow
                key={s.id}
                title={s.title}
                meta={
                  <>
                    <p>
                      {[
                        s.place ?? t("everybody"),
                        t("until", { date: formatDate(s.ends_on) }),
                      ].join(" · ")}
                    </p>
                    <p>{t("answeredByMorning", { n: s.answered, all: s.asked })}</p>
                  </>
                }
              >
                <div className="flex flex-wrap gap-3">
                  {s.ends_on > today ? (
                    <ActionForm action={endSurvey}>
                      {hidden(s.id)}
                      <SubmitButton size="md" variant="secondary">
                        <span>
                          {t("endToday")}
                          <span className="sr-only">, {s.title}</span>
                        </span>
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                  <ActionForm action={takeBackSurvey}>
                    {hidden(s.id)}
                    <SubmitButton size="md" variant="secondary">
                      <span>
                        {t("takeBack")}
                        <span className="sr-only">, {s.title}</span>
                      </span>
                    </SubmitButton>
                  </ActionForm>
                </div>
              </ActionRow>
            ))}
          </div>
          <BoxBody className="text-muted-foreground text-sm">{t("runningHint")}</BoxBody>
        </TintBox>
      ) : null}
      {over.length ? (
        <ListRows title={t("over")} count={over.length} tone="cream">
          {over.map((s) => (
            <ListRow
              key={s.id}
              href={`/app/${slug}/staff/surveys/${s.id}`}
              linkProps={{ prefetch: false }}
              title={s.title}
              meta={[
                s.place ?? t("everybody"),
                t("ended", { date: formatDate(s.ends_on) }),
                t("answered", { n: s.answered, all: s.asked }),
              ].join(" · ")}
              status={s.enough ? undefined : { label: t("notEnough"), tone: "neutral" }}
              word={tc("openRow")}
              fullTitle
              phoneFit
            />
          ))}
        </ListRows>
      ) : null}
    </div>
  );
}
