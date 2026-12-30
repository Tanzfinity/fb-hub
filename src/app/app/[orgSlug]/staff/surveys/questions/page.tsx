import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { formatDate } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { ListeningHeader, PartOff } from "@/modules/hr/listening/components/listening-header";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.listening.titles");
  return { title: t("questions") };
}

type Row = { id: string; name: string; answered: boolean; last_at: string };

/** Questions from people at HR's properties, waiting ones first. The words show only when one is opened. */
export default async function HrQuestionsPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/surveys/questions">) {
  const { orgSlug } = await params;
  const ws = await getHrWorkspace(orgSlug);
  const t = await getTranslations("hr.listening.inbox");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const header = <ListeningHeader ws={ws} page="questions" />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/surveys/questions`} />
      </div>
    );
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("hr_questions", { p_org: ws.organisation.id }));
  const { on, questions } = data as unknown as { on: boolean; questions: Row[] };
  const box = (title: string, rows: Row[], tone: "peach" | "cream") =>
    rows.length ? (
      <ListRows title={title} count={rows.length} tone={tone}>
        {rows.map((q) => (
          <ListRow
            key={q.id}
            href={`/app/${slug}/staff/surveys/questions/${q.id}`}
            linkProps={{ prefetch: false }}
            title={q.name}
            meta={t(q.answered ? "answeredOn" : "since", { date: formatDate(q.last_at) })}
            word={tc("openRow")}
            fullTitle
          />
        ))}
      </ListRows>
    ) : null;
  return (
    <div className="flex flex-col gap-6">
      {header}
      {on ? null : <PartOff slug={slug} />}
      {on && !questions.length ? <EmptyState title={t("none")} body={t("noneHint")} /> : null}
      {box(
        t("waiting"),
        questions.filter((q) => !q.answered),
        "peach",
      )}
      {box(
        t("answered"),
        questions.filter((q) => q.answered),
        "cream",
      )}
    </div>
  );
}
