import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate } from "@/core/time";
import { assertLoaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { ScoreForm } from "@/modules/hr/hiring/components/applicant-forms";
import { ScoreTable } from "@/modules/hr/hiring/components/score-table";
import type { Answers, Interview } from "@/modules/hr/hiring/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.hiring.mine");
  return { title: t("title") };
}

type Mine = Interview & {
  name: string;
  job: string;
  questions: string[];
  today: string;
  answers: Answers | null;
};

/** One interview for somebody who is asked to it: who, when, what they answered, and your scores. */
export default async function MyInterviewPage({
  params,
}: PageProps<"/app/[orgSlug]/me/interviews/[id]">) {
  const { orgSlug, id } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.hiring");
  const back = { href: `/app/${ws.organisation.slug}/me/interviews`, label: t("mine.title") };
  if (!twoStepOk(ws))
    return (
      <div className="flex w-full max-w-2xl flex-col gap-5">
        <PageHeader back={back} title={t("mine.title")} />
        <MfaRequired next={back.href} />
      </div>
    );
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_my_interview", { p_id: id });
  if (error && error.code !== "P0002") assertLoaded({ error });
  if (!data) notFound();
  const i = data as unknown as Mine;
  const past = i.on_date <= i.today;
  return (
    <div className="flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        back={back}
        keepBack
        title={i.name}
        eyebrow={[i.job, `${formatDate(i.on_date)}, ${i.at_time}`, i.place]
          .filter(Boolean)
          .join(" · ")}
      />
      {i.answers?.length ? (
        <TintBox heading="h2" tone="cream" title={t("mine.answers")}>
          <BoxBody>
            {i.answers.map((x, n) => (
              <div key={n}>
                <p className="font-semibold break-words">{x.q}</p>
                <p className="break-words whitespace-pre-line">{x.a || t("person.noAnswer")}</p>
              </div>
            ))}
          </BoxBody>
        </TintBox>
      ) : null}
      <TintBox heading="h2" tone="mauve" title={t(i.given ? "scores.title" : "scores.yours")}>
        <BoxBody>
          {i.given || i.cancelled ? null : past ? (
            <ScoreForm orgSlug={ws.organisation.slug} interviewId={i.id} questions={i.questions} />
          ) : (
            <p>{t("scores.later")}</p>
          )}
          <ScoreTable interview={i} />
          {i.open ? null : (
            <p className="text-muted-foreground text-sm">{t("scores.afterYours")}</p>
          )}
          <p className="text-muted-foreground text-sm">{t("scores.nothingAdded")}</p>
        </BoxBody>
      </TintBox>
      <p className="text-muted-foreground text-sm">{t("scores.onlyWork")}</p>
    </div>
  );
}
