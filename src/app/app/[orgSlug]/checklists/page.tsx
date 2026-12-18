import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ClipboardCheck, History, ListPlus, MapPin, Zap } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FeatureCard } from "@/components/ui/feature-card";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassRow, GlassRows } from "@/components/ui/glass-row";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatLongDate, formatTime } from "@/core/time";
import { dueNext, todayOrder } from "@/core/next-up";
import { ProgressTrack } from "@/components/ui/progress-track";
import { startRun } from "@/modules/daily-operations/actions";
import { getCurrentProperty } from "@/core/properties";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("checklists");
  return { title: t("title") };
}

export default async function ChecklistsTodayPage({
  params,
}: PageProps<"/app/[orgSlug]/checklists">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  const t = await getTranslations("checklists");
  const base = `/app/${ws.organisation.slug}/checklists`;
  const canRun = can(ws, "checklists.complete");

  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [
    { data: todayAll, error: todayError },
    { data: onDemandAll, error: onDemandError },
    { data: locationsAll },
  ] = await Promise.all([
    supabase.rpc("todays_checklists", { p_organisation_id: ws.organisation.id }),
    supabase
      .from("checklist_templates")
      .select("id, name, category, location_id")
      .eq("organisation_id", ws.organisation.id)
      .eq("frequency", "on_demand")
      .is("archived_at", null)
      .not("current_version_id", "is", null)
      .order("name"),
    supabase
      .from("locations")
      .select("id, name")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name"),
  ]);

  // Only the selected property.
  const today = (todayAll ?? []).filter((r) => !current || r.location_id === current.id);
  const onDemand = (onDemandAll ?? []).filter(
    (r) => !current || !r.location_id || r.location_id === current.id,
  );
  const locations = (locationsAll ?? []).filter((l) => !current || l.id === current.id);

  const byLocation = new Map<string, typeof today>();
  // To do first (overdue, then by due time), then what is done (board ST3).
  for (const row of todayOrder(today ?? [])) {
    byLocation.set(row.location_name, [...(byLocation.get(row.location_name) ?? []), row]);
  }
  const done = (today ?? []).filter((r) => r.run_status === "completed").length;
  // The header's clear-glass panel: the next three still to finish (plan 2026-12-13, L5).
  const next = dueNext(today);
  const nextShown = next.slice(0, 3);
  const rowId = (r: { template_id: string; location_id: string }) =>
    `checklist-${r.template_id}-${r.location_id}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("todayTitle")}
        description={
          today?.length ? t("todaySummary", { done, total: today.length }) : t("todayDescription")
        }
        actions={
          <>
            <Button asChild variant="secondary" size="md">
              <Link href={`${base}/history`}>
                <History aria-hidden />
                {t("history")}
              </Link>
            </Button>
            {can(ws, "checklists.manage") ? (
              <Button asChild size="md">
                <Link href={`${base}/templates`}>
                  <ListPlus aria-hidden />
                  {t("manageTemplates")}
                </Link>
              </Button>
            ) : null}
          </>
        }
        visual={
          todayError ? undefined : (
            <GlassPanel
              kicker={t("dueNextKicker")}
              title={t("dueNextTitle")}
              count={next.length}
              footer={
                <SeeMoreLink href="#today-list" total={next.length} shown={nextShown.length} />
              }
            >
              {nextShown.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("dueNextNone")}</p>
              ) : (
                <GlassRows>
                  {nextShown.map((row) => (
                    <GlassRow
                      key={rowId(row)}
                      href={row.run_id ? `${base}/runs/${row.run_id}` : `#${rowId(row)}`}
                      icon={ClipboardCheck}
                      title={row.template_name}
                      meta={[
                        row.location_name,
                        row.due_time ? t("dueBy", { time: formatTime(row.due_time) }) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      status={
                        row.is_overdue
                          ? { label: t("status.overdue"), tone: "danger" }
                          : row.run_id
                            ? { label: t("status.inProgress"), tone: "info" }
                            : { label: t("status.due") }
                      }
                    />
                  ))}
                </GlassRows>
              )}
            </GlassPanel>
          )
        }
      />
      {todayError || onDemandError ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}

      {today?.length ? (
        <Card className="flex flex-col gap-3 p-(--card-pad) sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <p className="text-sm font-semibold tabular-nums">
              {t("progressLine", { done, total: today.length })}
            </p>
            <ProgressTrack value={done} max={today.length} label={t("progressLabel")} />
          </div>
          {next[0] && canRun ? (
            next[0].run_id ? (
              <Button asChild size="lg" className="w-full sm:w-auto">
                <Link href={`${base}/runs/${next[0].run_id}`}>
                  {t("continueNext", { name: next[0].template_name })}
                </Link>
              </Button>
            ) : (
              <ActionForm action={startRun} hideSuccess>
                <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                <input type="hidden" name="templateId" value={next[0].template_id} />
                <input type="hidden" name="locationId" value={next[0].location_id} />
                <SubmitButton size="lg" className="w-full sm:w-auto">
                  {t("startNext", { name: next[0].template_name })}
                </SubmitButton>
              </ActionForm>
            )
          ) : null}
        </Card>
      ) : null}

      {!today?.length ? (
        <Card>
          <EmptyState
            icon={ClipboardCheck}
            title={t("noneToday")}
            body={can(ws, "checklists.manage") ? t("noneTodayManager") : t("noneTodayStaff")}
            action={
              can(ws, "checklists.manage") ? (
                <Button asChild>
                  <Link href={`${base}/templates/new`}>{t("createFirst")}</Link>
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div id="today-list" className="flex scroll-mt-24 flex-col gap-6">
          {[...byLocation.entries()].map(([locationName, rows]) => (
            <FeatureCard key={locationName} strip={1} icon={<MapPin />} title={locationName}>
              <ul className="divide-border flex flex-col divide-y">
                {rows.map((row) => (
                  <li
                    key={`${row.template_id}-${row.location_id}`}
                    id={rowId(row)}
                    className="flex scroll-mt-24 flex-col gap-3 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="font-semibold">{row.template_name}</span>
                      <span className="flex flex-wrap items-center gap-2 text-sm">
                        <Badge>{t(`categories.${row.category}`)}</Badge>
                        {row.due_time ? (
                          <span className="text-muted-foreground">
                            {t("dueBy", { time: formatTime(row.due_time) })}
                          </span>
                        ) : null}
                      </span>
                    </div>
                    <StatusBadge row={row} t={t} />
                    {row.run_id && (row.run_status === "completed" || !canRun) ? (
                      <Button asChild variant="secondary" size="md">
                        <Link href={`${base}/runs/${row.run_id}`}>{t("view")}</Link>
                      </Button>
                    ) : canRun ? (
                      <ActionForm action={startRun} hideSuccess>
                        <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                        <input type="hidden" name="templateId" value={row.template_id} />
                        <input type="hidden" name="locationId" value={row.location_id} />
                        <SubmitButton size="md" variant={row.run_id ? "secondary" : "primary"}>
                          {row.run_id ? t("continue") : t("start")}
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            </FeatureCard>
          ))}
        </div>
      )}

      {onDemand?.length && canRun ? (
        <FeatureCard strip={2} icon={<Zap />} title={t("onDemandTitle")}>
          <ul className="divide-border flex flex-col divide-y">
            {onDemand.map((tpl) => {
              const sites = (locations ?? []).filter(
                (l) => !tpl.location_id || l.id === tpl.location_id,
              );
              return (
                <li key={tpl.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
                  <span className="flex-1 font-semibold">{tpl.name}</span>
                  <div className="flex flex-wrap gap-2">
                    {sites.map((site) => (
                      <ActionForm key={site.id} action={startRun} hideSuccess>
                        <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                        <input type="hidden" name="templateId" value={tpl.id} />
                        <input type="hidden" name="locationId" value={site.id} />
                        <input type="hidden" name="scheduled" value="false" />
                        <SubmitButton size="md" variant="secondary">
                          {sites.length > 1 ? t("startAt", { location: site.name }) : t("start")}
                        </SubmitButton>
                      </ActionForm>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </FeatureCard>
      ) : null}
    </div>
  );
}

function StatusBadge({
  row,
  t,
}: {
  row: { run_status: string | null; is_overdue: boolean; run_id: string | null };
  t: Awaited<ReturnType<typeof getTranslations>>;
}) {
  if (row.run_status === "completed") return <Badge tone="success">{t("status.completed")}</Badge>;
  if (row.is_overdue) return <Badge tone="danger">{t("status.overdue")}</Badge>;
  if (row.run_id) return <Badge tone="info">{t("status.inProgress")}</Badge>;
  return <Badge>{t("status.due")}</Badge>;
}
