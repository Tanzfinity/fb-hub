import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { AddGoal, GoalRow } from "@/modules/staff/growing/components/goal-rows";
import { GrowingHeader } from "@/modules/staff/growing/components/growing-header";
import type { GrowingList } from "@/modules/staff/growing/types";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.growing.titles");
  return { title: t("goals") };
}

/** The people a manager looks after, and the goals of their teams and the business. */
export default async function GoalsPage({ params }: PageProps<"/app/[orgSlug]/staff/goals">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "staff.reviews") && !can(ws, "hr.view")) notFound();
  const t = await getTranslations("hr.growing");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const header = <GrowingHeader ws={ws} page="goals" />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/goals`} />
      </div>
    );
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("hr_growing_list", { p_org: ws.organisation.id }));
  const list = data as unknown as GrowingList;
  const business = list.goals.filter((g) => g.level === "business");
  const team = list.goals.filter((g) => g.level === "team");
  return (
    <div className="flex flex-col gap-6">
      {header}
      {list.reviews ? (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <ListRows title={t("people")} count={list.people.length}>
            {list.people.length ? (
              list.people.map((p) => (
                <ListRow
                  key={p.membership_id}
                  href={`/app/${slug}/staff/${p.membership_id}?tab=growing`}
                  linkProps={{ prefetch: false }}
                  title={p.name}
                  meta={[
                    p.position,
                    t("goalCount", { n: p.goals }),
                    p.next_at
                      ? t("nextOn", { date: formatDate(p.next_at) })
                      : p.last_on
                        ? t("lastOn", { date: formatDate(p.last_on) })
                        : t("noTalkYet"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  status={
                    p.needs_help
                      ? { label: t("needHelp", { n: p.needs_help }), tone: "warning" }
                      : undefined
                  }
                  word={tc("openRow")}
                  fullTitle
                  phoneFit
                />
              ))
            ) : (
              <EmptyState title={t("noPeople")} />
            )}
          </ListRows>
          <div className="flex min-w-0 flex-col gap-6">
            {team.length || list.teams.length ? (
              <TintBox heading="h2" tone="mauve" title={t("teamGoals")} count={team.length}>
                <OpenRows>
                  {team.map((g) => (
                    <GoalRow key={g.id} slug={slug} goal={g} owner="" />
                  ))}
                  {list.teams.length ? (
                    <AddGoal
                      slug={slug}
                      teams={list.teams}
                      supports={business.map((g) => ({ id: g.id, title: g.title }))}
                    />
                  ) : null}
                </OpenRows>
              </TintBox>
            ) : null}
            {business.length || list.can_business ? (
              <TintBox heading="h2" tone="cream" title={t("businessGoals")} count={business.length}>
                <OpenRows>
                  {business.map((g) => (
                    <GoalRow key={g.id} slug={slug} goal={g} owner="" />
                  ))}
                  {list.can_business ? <AddGoal slug={slug} /> : null}
                </OpenRows>
              </TintBox>
            ) : null}
          </div>
        </div>
      ) : (
        <TintBox heading="h2" tone="cream" title={t("hrReads")}>
          <BoxBody>{t("hrReadsLine")}</BoxBody>
        </TintBox>
      )}
      {list.left.length ? (
        <ListRows title={t("left")} count={list.left.length} tone="cream">
          {list.left.map((p) => (
            <ListRow
              key={p.membership_id}
              href={`/app/${slug}/staff/goals/person/${p.membership_id}`}
              linkProps={{ prefetch: false }}
              title={p.name}
              meta={p.ends_on ? t("leftOn", { date: formatDate(p.ends_on) }) : undefined}
              word={tc("openRow")}
              fullTitle
            />
          ))}
        </ListRows>
      ) : null}
    </div>
  );
}
