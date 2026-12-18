import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { UserPlus } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatLongDate, londonToday } from "@/core/time";
import { nextCheckin, signsByPerson } from "@/modules/staff/new-starters";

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
  const [team, { properties }, { data: starters }, { data: signRows }, { data: leavers }] =
    await Promise.all([
      listTeam(ws),
      getCurrentProperty(ws),
      supabase.rpc("ns_new_starters", { p_org: orgId }),
      supabase.rpc("ns_signs", { p_org: orgId }),
      supabase.rpc("ns_early_leavers", { p_org: orgId, p_months: 12 }),
    ]);
  const nameOf = new Map(team.map((m) => [m.membershipId, m.name]));
  const siteName = new Map(properties.map((p) => [p.id, p.name]));
  const signs = signsByPerson(signRows ?? []);
  const today = londonToday();
  const base = `/app/${ws.organisation.slug}`;
  const people = (starters ?? []).filter((s) => s.membership_id !== ws.membershipId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        title={t("title")}
        description={t("description")}
      />
      <WorkforceTabs ws={ws} />

      <Card>
        <CardHeader>
          <CardTitle>{t("listTitle")}</CardTitle>
          <CardDescription>{t("listHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          {people.length ? (
            <ListRows label={t("listTitle")}>
              {people.map((p) => {
                const started = p.starts_on <= today;
                const next = started ? nextCheckin(p.starts_on, p.done_days, today) : null;
                const mine = signs.get(p.membership_id) ?? [];
                const overdue = (next?.overdueDays ?? 0) > 0;
                const meta = [
                  started
                    ? t("startedOn", { date: formatDate(p.starts_on) })
                    : t("startsOn", { date: formatDate(p.starts_on) }),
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
                    href={`${base}/staff/${p.membership_id}`}
                    icon={UserPlus}
                    tone={overdue ? "danger" : mine.length ? "warning" : "accent"}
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
            </ListRows>
          ) : (
            <p className="text-muted-foreground text-sm">{t("none")}</p>
          )}
        </CardContent>
      </Card>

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
    </div>
  );
}
