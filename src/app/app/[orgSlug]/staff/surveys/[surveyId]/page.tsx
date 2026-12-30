import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { uuidSchema } from "@/core/schemas";
import { formatDate } from "@/core/time";
import { assertLoaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { CHOICES, shares, type Results } from "@/modules/hr/listening/shared";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.listening.results");
  return { title: t("title") };
}

/** The results of a survey that is over. The database holds back what fewer than the least number answered. */
export default async function SurveyResultsPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/surveys/[surveyId]">) {
  const { orgSlug, surveyId } = await params;
  const ws = await getHrWorkspace(orgSlug);
  if (!uuidSchema.safeParse(surveyId).success) notFound();
  const t = await getTranslations("hr.listening.results");
  const ts = await getTranslations("hr.listening.survey");
  const slug = ws.organisation.slug;
  const back = { href: `/app/${slug}/staff/surveys`, label: t("back") };
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} back={back} />
        <MfaRequired next={`/app/${slug}/staff/surveys/${surveyId}`} />
      </div>
    );
  const supabase = await createClient();
  const result = await supabase.rpc("hr_survey_results", { p_survey: surveyId });
  if (result.error?.code === "P0002") notFound();
  if (result.error?.code === "P0001")
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} back={back} />
        <Alert tone="info">{t("tomorrow")}</Alert>
      </div>
    );
  assertLoaded(result);
  const r = result.data as unknown as Results;
  const choices = (counts: number[]) =>
    shares(counts).map(({ n, share }, i) => ({
      label: ts(`choices.${CHOICES[i]}`),
      value: t("share", { n, share }),
    }));
  const groups = r.groups ?? [];
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHeader
        title={r.title}
        back={back}
        description={[
          r.place ?? t("everybody"),
          t("dates", { from: formatDate(r.sent_on), to: formatDate(r.ends_on) }),
          t("answered", { n: r.answered, all: r.asked }),
        ].join(" · ")}
      />
      {r.enough ? null : (
        <EmptyState title={t("notEnough")} body={t("notEnoughHint", { least: r.least })} />
      )}
      {r.questions?.map((q, i) => (
        <TintBox key={i} heading="h2" tone={q.kind === "words" ? "cream" : "peach"} title={q.text}>
          {q.kind === "choice" ? (
            <FactRows facts={choices(q.counts ?? [])} />
          ) : q.words?.length ? (
            <ul className="divide-border border-border divide-y border-t">
              {q.words.map((w, j) => (
                <li key={j} className="px-5 py-3 break-words whitespace-pre-line">
                  {w}
                </li>
              ))}
            </ul>
          ) : (
            <BoxBody className="text-muted-foreground">
              {t(r.trimmed ? "wordsGone" : "noWords")}
            </BoxBody>
          )}
        </TintBox>
      ))}
      {groups.length ? (
        <TintBox
          heading="h2"
          tone="mauve"
          title={t("groups")}
          description={t("groupsHint", { least: r.least })}
        >
          <OpenRows>
            {groups.map((g) => (
              <OpenRow
                key={g.name ?? "other"}
                title={g.name ?? t("otherTeams")}
                meta={t("answers", { n: g.answered })}
                flush
              >
                {r.questions?.map((q, i) =>
                  q.kind === "choice" ? (
                    <div key={i} className="bg-surface">
                      <p className="px-5 pt-3 pb-2 font-semibold break-words">{q.text}</p>
                      <FactRows facts={choices(g.counts[i])} />
                    </div>
                  ) : null,
                )}
              </OpenRow>
            ))}
          </OpenRows>
        </TintBox>
      ) : null}
      {r.enough ? <p className="text-muted-foreground max-w-3xl text-sm">{t("careful")}</p> : null}
    </div>
  );
}
