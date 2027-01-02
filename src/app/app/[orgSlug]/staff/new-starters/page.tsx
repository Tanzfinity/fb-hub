import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/ui/feedback";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ListRow, ListRows } from "@/components/ui/list-row";
import Link from "@/components/ui/link";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { listFormerPeople, listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { KeepCheckins } from "@/modules/staff/components/keep-checkins";
import { KEEP_MONTHS, nextCheckin, signsByPerson } from "@/modules/staff/new-starters";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("staff.newStarters");
  return { title: t("title") };
}

/** First 90 days: the people a manager is keeping an eye on, and early leavers per site. */
export default async function NewStartersPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/new-starters">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  if (!can(ws, "staff.new_starters")) notFound();
  const t = await getTranslations("staff.newStarters");
  const supabase = await createClient();
  const orgId = ws.organisation.id;
  // With HR & Payroll every keeping time is chosen in HR set-up; here only without it.
  const hrSetup = ws.enabledModules.has("hr_pay");
  const showKeep = can(ws, "org.manage") || (hrSetup && can(ws, "hr.view"));
  const [
    team,
    former,
    { properties },
    { data: starters },
    { data: signRows },
    { data: leavers },
    keep,
  ] = await Promise.all([
    listTeam(ws),
    listFormerPeople(ws),
    getCurrentProperty(ws),
    loaded(supabase.rpc("ns_new_starters", { p_org: orgId })),
    loaded(supabase.rpc("ns_signs", { p_org: orgId })),
    loaded(supabase.rpc("ns_early_leavers", { p_org: orgId, p_months: 12 })),
    showKeep ? loaded(supabase.rpc("ns_keep_months", { p_org: orgId })) : null,
  ]);
  const keepMonths = keep?.data ?? null;
  const nameOf = new Map([...former, ...team].map((m) => [m.membershipId, m.name]));
  const siteName = new Map(properties.map((p) => [p.id, p.name]));
  const signs = signsByPerson(signRows ?? []);
  const today = londonToday();
  const base = `/app/${ws.organisation.slug}`;
  const people = (starters ?? []).filter((s) => s.membership_id !== ws.membershipId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      <WorkforceTabs ws={ws} />

      <ListRows title={t("listTitle")} count={people.length} description={t("listHint")}>
        {people.length ? (
          <>
            {people.map((p) => {
              const started = p.starts_on <= today;
              const next = started ? nextCheckin(p.starts_on, p.done_days, today) : null;
              const mine = signs.get(p.membership_id) ?? [];
              const overdue = (next?.overdueDays ?? 0) > 0;
              const meta = [
                started
                  ? t("startedOn", { date: formatDate(p.starts_on) }).replace(/\.$/, "")
                  : t("startsOn", { date: formatDate(p.starts_on) }).replace(/\.$/, ""),
                next
                  ? t("nextCheckin", { day: next.day, date: formatDate(next.dueOn) })
                  : started
                    ? t("allDone")
                    : null,
                p.buddy_membership_id
                  ? t("buddyName", { name: nameOf.get(p.buddy_membership_id) ?? "—" })
                  : t("noBuddy"),
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <ListRow
                  key={p.membership_id}
                  href={`${base}/staff/${p.membership_id}?tab=onboarding`}
                  title={nameOf.get(p.membership_id) ?? "—"}
                  meta={meta}
                  status={
                    overdue
                      ? { label: t("overdue"), tone: "danger" }
                      : mine.length
                        ? { label: t("signsCount", { n: mine.length }), tone: "warning" }
                        : undefined
                  }
                  fullTitle
                />
              );
            })}
          </>
        ) : (
          <EmptyState title={t("none")} />
        )}
      </ListRows>

      <Card>
        <CardHeader>
          <CardTitle>{t("leaversTitle")}</CardTitle>
          <CardDescription>{t("leaversHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          {leavers?.length ? (
            <ul className="divide-border flex flex-col divide-y">
              {leavers.map((l) => (
                <li key={l.location_id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                  <span className="flex-1 font-medium">{siteName.get(l.location_id) ?? "—"}</span>
                  <span className="text-sm tabular-nums">
                    {t("leaversLine", { leavers: l.leavers, starters: l.starters })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noLeavers")}</p>
          )}
        </CardContent>
      </Card>

      {keepMonths === null ? null : (
        <TintBox heading="h2" tone="peach" title={t("keep.title")}>
          <BoxBody>
            {hrSetup ? (
              <>
                <p>{t("keep.now", { months: keepMonths })}</p>
                {can(ws, "hr.view") ? (
                  <Button asChild variant="secondary" size="md" className="self-start">
                    <Link href={`${base}/staff/hr-setup`}>{t("keep.inHr")}</Link>
                  </Button>
                ) : null}
              </>
            ) : (
              <KeepCheckins
                orgSlug={ws.organisation.slug}
                months={keepMonths}
                // Another time can come from HR set-up, before HR & Payroll was switched off.
                choices={[...new Set([...KEEP_MONTHS, keepMonths])]
                  .sort((a, b) => a - b)
                  .map((months) => ({ months, label: t("keep.months", { months }) }))}
                words={{
                  label: t("keep.label"),
                  hint: t("keep.hint"),
                  shorter: t("keep.shorter"),
                  understood: t("keep.understood"),
                  save: t("keep.save"),
                }}
              />
            )}
          </BoxBody>
        </TintBox>
      )}
    </div>
  );
}
