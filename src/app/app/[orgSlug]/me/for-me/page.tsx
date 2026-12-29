import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { ActivityRows } from "@/modules/hr/listening/components/activity-rows";
import { ThanksBox } from "@/modules/hr/listening/components/thanks-box";
import type { Activity, Mine, MyQuestions, Thanks } from "@/modules/hr/listening/shared";
import { GrowingPanel } from "@/modules/staff/growing/components/growing-panel";
import { loadGrowing } from "@/modules/staff/growing/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.growing");
  return { title: t("forMe") };
}

/** The person's own page: thank-yous, goals and one-to-ones, what is coming up, and Ask HR (drawing 5). */
export default async function ForMePage({ params }: PageProps<"/app/[orgSlug]/me/for-me">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.growing");
  const tl = await getTranslations("hr.listening");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const org = { p_org: ws.organisation.id };
  const [growing, { data: mine }] = await Promise.all([
    loadGrowing(ws.membershipId),
    loaded(supabase.rpc("hr_listening_mine", org)),
  ]);
  if (!growing) notFound();
  const on = mine as unknown as Mine;
  const none = Promise.resolve({ data: null });
  const [thanks, activities, questions] = await Promise.all([
    loaded(on.thanks ? supabase.rpc("hr_thanks", org) : none),
    loaded(on.activities ? supabase.rpc("hr_activities", org) : none),
    loaded(on.ask_hr ? supabase.rpc("hr_my_questions", org) : none),
  ]);
  const coming = (activities.data as unknown as { coming: Activity[] } | null)?.coming ?? [];
  const asked = (questions.data as unknown as MyQuestions | null)?.questions ?? [];
  return (
    <div className="flex w-full flex-col gap-6">
      <PageHeader
        title={t("forMe")}
        description={growing.position ?? undefined}
        back={{ href: `/app/${slug}/me`, label: t("me") }}
      />
      {thanks.data ? <ThanksBox slug={slug} thanks={thanks.data as unknown as Thanks} /> : null}
      <GrowingPanel slug={slug} person={ws.membershipId} growing={growing} />
      {on.activities || on.ask_hr ? (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          {on.activities ? (
            <TintBox heading="h2" tone="cream" title={tl("activities.comingUp")}>
              {coming.length ? (
                <ActivityRows slug={slug} activities={coming} />
              ) : (
                <BoxBody className="text-muted-foreground">{tl("activities.none")}</BoxBody>
              )}
            </TintBox>
          ) : null}
          {on.ask_hr ? (
            <ListRows title={tl("ask.box")} tone="mauve">
              {asked.slice(0, 3).map((q) => (
                <ListRow
                  key={q.id}
                  href={`/app/${slug}/me/ask-hr`}
                  linkProps={{ prefetch: false }}
                  title={q.notes[0]?.words}
                  meta={tl(q.answered ? "ask.answered" : "ask.waiting", {
                    date: formatDate(q.last_at),
                  })}
                  word={tc("openRow")}
                />
              ))}
              <ListRow
                href={`/app/${slug}/me/ask-hr`}
                title={tl("ask.newRow")}
                meta={tl("ask.newRowHint")}
                word={tc("openRow")}
                fullTitle
              />
            </ListRows>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
