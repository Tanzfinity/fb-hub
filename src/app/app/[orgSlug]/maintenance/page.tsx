import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimit } from "@/components/department-limit";
import { workspaceAt } from "@/core/department-limits";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { CalendarCog, ChevronRight, Wrench } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { HeroCard } from "@/components/ui/hero-card";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassRow, GlassRows } from "@/components/ui/glass-row";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { overdue } from "@/core/hero-figures";
import { MaintenanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { LinkTabs } from "@/components/ui/link-tabs";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, formatLongDate, londonToday } from "@/core/time";
import { getCurrentProperty } from "@/core/properties";
import {
  OPEN_STATUSES,
  PRIORITY_RANK,
  PRIORITY_TONE,
  STATUS_TONE,
  isOpen,
} from "@/modules/maintenance/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("maintenance");
  return { title: t("title") };
}

const VIEWS = ["open", "mine", "closed"] as const;
type View = (typeof VIEWS)[number];

export default async function MaintenancePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/maintenance">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "maintenance");
  const t = await getTranslations("maintenance");
  const base = `/app/${ws.organisation.slug}/maintenance`;
  const requested = typeof sp.view === "string" ? sp.view : "";
  const view: View = (VIEWS as readonly string[]).includes(requested)
    ? (requested as View)
    : "open";

  const supabase = await createClient();
  const [{ current }, limits] = await Promise.all([getCurrentProperty(ws), propertyLimits(ws)]);
  const { ws: here, limited } = workspaceAt(ws, limits, current?.id ?? null);
  const manager = can(here, "maintenance.manage");
  let query = supabase
    .from("mt_jobs")
    .select(
      "id, location_id, asset_id, kind, title, priority, status, assigned_to, contractor, due_on, reported_at, fixed_at",
    )
    .eq("organisation_id", ws.organisation.id)
    .order("reported_at", { ascending: false })
    // Open jobs are re-sorted by priority, so read enough that an older urgent
    // job cannot fall outside the window.
    .limit(view === "open" ? 1000 : 100);
  if (view === "mine") {
    query = query.or(`reported_by.eq.${ws.user.id},assigned_to.eq.${ws.user.id}`);
  } else {
    if (current) query = query.eq("location_id", current.id);
    query =
      view === "closed"
        ? query.in("status", ["fixed", "cancelled"])
        : query.in("status", [...OPEN_STATUSES]);
  }
  const [{ data: jobs, error: jobsError }, people, { data: locations }, { data: assets }] =
    await Promise.all([
      query,
      listPeople(ws),
      supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
      supabase.from("mt_assets").select("id, name").eq("organisation_id", ws.organisation.id),
    ]);
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const assetName = new Map((assets ?? []).map((a) => [a.id, a.name]));
  const today = londonToday();
  const sorted =
    view === "open"
      ? [...(jobs ?? [])].sort(
          (a, b) =>
            (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
            (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999") ||
            b.reported_at.localeCompare(a.reported_at),
        )
      : (jobs ?? []);
  const late = overdue(sorted, today, (j) => ({ due: j.due_on, active: isOpen(j.status) }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("title")}
        description={manager ? t("descriptionManager") : t("descriptionStaff")}
        actions={
          <>
            {manager ? (
              <Button asChild variant="secondary">
                <Link href={`${base}/new?kind=service`}>
                  <CalendarCog aria-hidden />
                  {t("planService")}
                </Link>
              </Button>
            ) : null}
            {can(ws, "maintenance.report") ? (
              <Button asChild variant="accent">
                <Link href={`${base}/new`}>
                  <Wrench aria-hidden />
                  {t("report")}
                </Link>
              </Button>
            ) : null}
          </>
        }
        visual={
          view === "open" && !jobsError ? (
            // The header's clear-glass panel: the three most urgent open jobs (plan 2026-12-13, L5).
            <GlassPanel
              kicker={t("openJobsKicker")}
              title={t("openJobsTitle")}
              count={sorted.length}
              footer={
                <SeeMoreLink
                  href="#jobs"
                  total={sorted.length}
                  shown={Math.min(3, sorted.length)}
                />
              }
            >
              {sorted.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("openJobsNone")}</p>
              ) : (
                <GlassRows>
                  {sorted.slice(0, 3).map((job) => (
                    <GlassRow
                      key={job.id}
                      href={`${base}/${job.id}`}
                      icon={Wrench}
                      title={job.title}
                      meta={[
                        site.get(job.location_id),
                        job.due_on ? t("dueOn", { date: formatDate(job.due_on) }) : null,
                        job.due_on !== null && job.due_on < today ? t("overdue") : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      status={{
                        label: t(`priorities.${job.priority}`),
                        tone: PRIORITY_TONE[job.priority],
                      }}
                    />
                  ))}
                </GlassRows>
              )}
            </GlassPanel>
          ) : undefined
        }
      />
      <MaintenanceTabs ws={ws} />
      {limited("maintenance") ? (
        <DepartmentLimit area="maintenance" failed={limits.failed} />
      ) : null}

      {jobsError ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}

      <LinkTabs
        label={t("viewsLabel")}
        tabs={VIEWS.map((v) => ({
          href: v === "open" ? base : `${base}?view=${v}`,
          label: t(`views.${v}`),
          active: v === view,
        }))}
      />

      {view === "open" && !jobsError ? (
        <HeroCard
          title={t("hero.title")}
          value={sorted.length}
          pill={
            late.length
              ? { label: t("hero.overdue", { count: late.length }), tone: "danger" }
              : undefined
          }
          zeroNote={t("hero.none")}
          href={late[0] ? `${base}/${late[0].id}` : "#jobs"}
          linkLabel={late[0] ? t("hero.linkFirst") : t("hero.linkList")}
        />
      ) : null}

      {/* The hero's arrow goes to #jobs, so the anchor wraps the list and its empty state alike. */}
      <div id="jobs" className="scroll-mt-24">
        {jobsError ? null : sorted.length === 0 ? (
          <EmptyState
            icon={Wrench}
            title={
              view === "mine" ? t("noneMine") : view === "closed" ? t("noneClosed") : t("none")
            }
            body={t("noneBody")}
            action={
              view !== "closed" && can(ws, "maintenance.report") ? (
                <Button asChild variant="accent">
                  <Link href={`${base}/new`}>
                    <Wrench aria-hidden />
                    {t("report")}
                  </Link>
                </Button>
              ) : null
            }
          />
        ) : (
          <Card>
            <CardContent className="p-0">
              <ul className="divide-border divide-y">
                {sorted.map((job) => {
                  const overdue = isOpen(job.status) && job.due_on !== null && job.due_on < today;
                  return (
                    <li key={job.id}>
                      <Link
                        href={`${base}/${job.id}`}
                        className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                      >
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className="truncate font-semibold">{job.title}</span>
                          <span className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={PRIORITY_TONE[job.priority]}>
                              {t(`priorities.${job.priority}`)}
                            </Badge>
                            <Badge tone={STATUS_TONE[job.status]}>
                              {t(`statuses.${job.status}`)}
                            </Badge>
                            <Badge>{t(`kinds.${job.kind}`)}</Badge>
                            {overdue ? <Badge tone="danger">{t("overdue")}</Badge> : null}
                          </span>
                          <span className="text-muted-foreground text-xs">
                            {[
                              site.get(job.location_id),
                              job.asset_id ? assetName.get(job.asset_id) : null,
                              job.due_on
                                ? t("dueOn", { date: formatDate(job.due_on) })
                                : formatDateTime(job.reported_at),
                              job.assigned_to
                                ? t("withPerson", { name: displayName(people, job.assigned_to) })
                                : job.contractor
                                  ? t("withContractor", { name: job.contractor })
                                  : isOpen(job.status)
                                    ? t("unassigned")
                                    : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </div>
                        <ChevronRight
                          className="text-muted-foreground size-4 shrink-0"
                          aria-hidden
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
