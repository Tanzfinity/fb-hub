import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Megaphone, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { LinkTabs } from "@/components/ui/link-tabs";
import { HeroCard } from "@/components/ui/hero-card";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassRow, GlassRows } from "@/components/ui/glass-row";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { cappedTotal, queueFigures } from "@/core/hero-figures";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, formatLongDate } from "@/core/time";
import { newestOpen } from "@/core/next-up";
import { getCurrentProperty } from "@/core/properties";
import { issueRowView } from "@/modules/incidents/row-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("incidents");
  return { title: t("title") };
}

const VIEWS = ["active", "resolved", "mine"] as const;
/** The Active view reads at most this many issues (see the query). */
const ACTIVE_LIMIT = 1000;
type View = (typeof VIEWS)[number];

export default async function IssuesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/issues">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "incidents");
  const t = await getTranslations("incidents");
  const base = `/app/${ws.organisation.slug}/issues`;
  const manager = can(ws, "incidents.manage");
  const requested = typeof sp.view === "string" ? sp.view : "";
  const view: View = manager
    ? (VIEWS as readonly string[]).includes(requested)
      ? (requested as View)
      : "active"
    : "mine";

  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  let query = supabase
    .from("incident_reports")
    .select(
      "id, location_id, kind, food_category, severity, title, status, reported_by, reported_at, assigned_to",
    )
    .eq("organisation_id", ws.organisation.id)
    .order("reported_at", { ascending: false })
    // Active issues are re-sorted by severity, so read enough that an older
    // critical issue cannot fall outside the window.
    .limit(view === "active" ? ACTIVE_LIMIT : 100);
  if (view === "mine") {
    query = query.or(`reported_by.eq.${ws.user.id},assigned_to.eq.${ws.user.id}`);
  } else {
    if (current) query = query.eq("location_id", current.id);
    query = view === "resolved" ? query.eq("status", "resolved") : query.neq("status", "resolved");
  }
  const [{ data: issues, error: issuesError }, people, { data: locations }] = await Promise.all([
    query,
    listPeople(ws),
    supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
  ]);
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const severityRank = { critical: 0, high: 1, medium: 2, low: 3 } as Record<string, number>;
  const sorted =
    view === "active"
      ? [...(issues ?? [])].sort(
          (a, b) =>
            (severityRank[a.severity] ?? 9) - (severityRank[b.severity] ?? 9) ||
            b.reported_at.localeCompare(a.reported_at),
        )
      : (issues ?? []);
  // The hero summarises the Active list exactly as shown: unresolved issues at this property.
  const hero = queueFigures(sorted, (i) => i.severity === "critical");
  const heroShown = manager && view === "active" && !issuesError;
  // The header's clear-glass panel: the newest unresolved issues in this list (plan 2026-12-13, L5).
  const newest = view === "resolved" || issuesError ? null : newestOpen(issues ?? []);
  const newestShown = (newest ?? []).slice(0, 3);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("title")}
        description={manager ? t("descriptionManager") : t("descriptionStaff")}
        actions={
          can(ws, "incidents.report") ? (
            <Button asChild variant="accent">
              <Link href={`${base}/new`}>
                <Megaphone aria-hidden />
                {t("report")}
              </Link>
            </Button>
          ) : undefined
        }
        visual={
          newest ? (
            <GlassPanel
              kicker={t("newestKicker")}
              title={t("newestTitle")}
              count={newest.length}
              footer={
                <SeeMoreLink href="#issue-list" total={newest.length} shown={newestShown.length} />
              }
            >
              {newestShown.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("newestNone")}</p>
              ) : (
                <GlassRows>
                  {newestShown.map((issue) => (
                    <GlassRow
                      key={issue.id}
                      href={`${base}/${issue.id}`}
                      icon={TriangleAlert}
                      title={issue.title}
                      meta={[site.get(issue.location_id), formatDateTime(issue.reported_at)]
                        .filter(Boolean)
                        .join(" · ")}
                      status={{
                        label: t(`severities.${issue.severity}`),
                        tone: issueRowView(issue).pill,
                      }}
                    />
                  ))}
                </GlassRows>
              )}
            </GlassPanel>
          ) : undefined
        }
      />

      {heroShown ? (
        <HeroCard
          title={t("hero.title")}
          value={cappedTotal({ active: hero.count }, { active: ACTIVE_LIMIT })}
          pill={
            hero.urgent
              ? { label: t("hero.critical", { count: hero.urgent }), tone: "danger" }
              : undefined
          }
          zeroNote={t("hero.none")}
          href={hero.firstUrgent ? `${base}/${hero.firstUrgent.id}` : "#issue-list"}
          linkLabel={hero.firstUrgent ? t("hero.linkCritical") : t("hero.linkList")}
        />
      ) : null}
      {issuesError ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}

      {manager ? (
        <LinkTabs
          label={t("viewsLabel")}
          tabs={VIEWS.map((v) => ({
            href: v === "active" ? base : `${base}?view=${v}`,
            label: t(`views.${v}`),
            active: v === view,
          }))}
        />
      ) : null}

      <div id="issue-list" className="scroll-mt-24">
        {issuesError ? null : sorted.length === 0 ? (
          <EmptyState
            icon={TriangleAlert}
            title={view === "mine" ? t("noneMine") : t("none")}
            body={t("noneBody")}
          />
        ) : (
          <ListRows>
            {sorted.map((issue) => {
              const row = issueRowView(issue);
              return (
                <ListRow
                  key={issue.id}
                  href={`${base}/${issue.id}`}
                  icon={TriangleAlert}
                  tone={row.tone}
                  fullTitle
                  title={issue.title}
                  meta={[
                    t(`statuses.${issue.status}`),
                    issue.food_category
                      ? `${t(`kinds.${issue.kind}`)} (${t(`foodCategories.${issue.food_category}`)})`
                      : t(`kinds.${issue.kind}`),
                    site.get(issue.location_id),
                    formatDateTime(issue.reported_at),
                    issue.assigned_to
                      ? t("ownerShort", { name: displayName(people, issue.assigned_to) })
                      : manager
                        ? t("unassigned")
                        : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  status={{ label: t(`severities.${issue.severity}`), tone: row.pill }}
                />
              );
            })}
          </ListRows>
        )}
      </div>
    </div>
  );
}
