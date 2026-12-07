import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight, ClipboardList, Play } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { HeroCard } from "@/components/ui/hero-card";
import { overdue } from "@/core/hero-figures";
import { AuditsTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { Label, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime, londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import { startAudit } from "@/modules/audits/actions";
import { RUN_STATUS_TONE } from "@/modules/audits/constants";
import { ScoreBadge } from "@/modules/audits/components/score-badge";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("audits");
  return { title: t("title") };
}

const VIEWS = ["recent", "awaiting", "in_progress"] as const;
type View = (typeof VIEWS)[number];

export default async function AuditsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/audits">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "audits");
  const t = await getTranslations("audits");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/audits`;
  const manager = can(ws, "audits.manage");
  const requested = typeof sp.view === "string" ? sp.view : "";
  const view: View = (VIEWS as readonly string[]).includes(requested)
    ? (requested as View)
    : "recent";

  const supabase = await createClient();
  const { current, properties } = await getCurrentProperty(ws);
  let runs = supabase
    .from("au_runs")
    .select(
      "id, location_id, template_id, status, started_by, started_at, submitted_at, score_pct, passed, critical_failed",
    )
    .eq("organisation_id", ws.organisation.id)
    .limit(100);
  if (current) runs = runs.eq("location_id", current.id);
  runs =
    view === "in_progress"
      ? runs.eq("status", "in_progress").order("started_at", { ascending: false })
      : view === "awaiting"
        ? runs.eq("status", "submitted").order("submitted_at", { ascending: true })
        : runs.in("status", ["submitted", "approved"]).order("submitted_at", { ascending: false });

  const [{ data: schedule }, { data: runRows }, { data: templates }, people] = await Promise.all([
    supabase.rpc("au_schedule", { p_organisation_id: ws.organisation.id }),
    runs,
    supabase
      .from("au_templates")
      .select("id, name, location_id, archived_at, current_version_id")
      .eq("organisation_id", ws.organisation.id)
      .order("name"),
    listPeople(ws),
  ]);

  const today = londonToday();
  const soon = addDays(today, 7);
  const due = (schedule ?? [])
    .filter((s) => !current || s.location_id === current.id)
    .filter((s) => s.in_progress_run || s.next_due_on <= soon)
    .sort((a, b) => a.next_due_on.localeCompare(b.next_due_on));
  const late = overdue(due, today, (s) => ({ due: s.next_due_on, active: !s.in_progress_run }));
  const templateName = new Map((templates ?? []).map((tpl) => [tpl.id, tpl.name]));
  const site = new Map(properties.map((p) => [p.id, p.name]));
  const startable = (templates ?? []).filter((tpl) => !tpl.archived_at && tpl.current_version_id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={manager ? t("descriptionManager") : t("descriptionStaff")}
      />
      <AuditsTabs ws={ws} />

      <HeroCard
        title={t("hero.title")}
        period={t("hero.period")}
        value={due.length}
        pill={
          late.length
            ? { label: t("hero.overdue", { count: late.length }), tone: "danger" }
            : undefined
        }
        zeroNote={t("hero.none")}
        href="#due"
        linkLabel={t("hero.link")}
        className="max-w-xl"
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card id="due" className="scroll-mt-24">
          <CardHeader>
            <CardTitle>{t("dueTitle")}</CardTitle>
            <CardDescription>{t("dueHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            {due.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("noneDue")}</p>
            ) : (
              <ul className="divide-border divide-y">
                {due.map((s) => {
                  const overdue = s.next_due_on < today;
                  return (
                    <li
                      key={`${s.template_id}-${s.location_id}`}
                      className="flex flex-wrap items-center gap-3 py-3"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="font-semibold">{s.template_name}</span>
                        <span className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                          {current ? null : <span>{s.location_name} ·</span>}
                          {s.in_progress_run ? (
                            <Badge tone="info">{t("statuses.in_progress")}</Badge>
                          ) : overdue ? (
                            <Badge tone="danger">
                              {t("overdueSince", { date: formatDate(s.next_due_on) })}
                            </Badge>
                          ) : (
                            <span>{t("dueOn", { date: formatDate(s.next_due_on) })}</span>
                          )}
                          {s.last_submitted_at ? (
                            <span>
                              ·{" "}
                              {t("lastDone", {
                                date: formatDate(s.last_submitted_at.slice(0, 10)),
                              })}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      {s.in_progress_run ? (
                        <Button asChild size="sm" variant="secondary">
                          <Link href={`${base}/runs/${s.in_progress_run}`}>{t("open")}</Link>
                        </Button>
                      ) : (
                        <ActionForm action={startAudit}>
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="templateId" value={s.template_id} />
                          <input type="hidden" name="locationId" value={s.location_id} />
                          <ClientIdField />
                          <SubmitButton size="sm">
                            <Play aria-hidden />
                            {t("start")}
                          </SubmitButton>
                        </ActionForm>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("startTitle")}</CardTitle>
            <CardDescription>{t("startHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            {startable.length === 0 ? (
              <div className="flex flex-col gap-3">
                <p className="text-muted-foreground text-sm">
                  {manager ? t("noTemplatesManager") : t("noTemplatesStaff")}
                </p>
                {manager ? (
                  <Button asChild variant="secondary" className="self-start">
                    <Link href={`${base}/templates`}>{t("templates.title")}</Link>
                  </Button>
                ) : null}
              </div>
            ) : (
              <ActionForm action={startAudit}>
                <input type="hidden" name="orgSlug" value={slug} />
                <ClientIdField />
                <div className="flex flex-col gap-2">
                  <Label htmlFor="start-template">{t("template")}</Label>
                  <Select id="start-template" name="templateId" required>
                    {startable.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name}
                        {tpl.location_id && site.get(tpl.location_id)
                          ? ` (${site.get(tpl.location_id)})`
                          : ""}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="start-location">{t("property")}</Label>
                  <Select
                    id="start-location"
                    name="locationId"
                    defaultValue={current?.id ?? properties[0]?.id}
                    required
                  >
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <SubmitButton className="self-start">
                  <Play aria-hidden />
                  {t("start")}
                </SubmitButton>
              </ActionForm>
            )}
          </CardContent>
        </Card>
      </div>

      <nav aria-label={t("viewsLabel")} className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link
            key={v}
            href={v === "recent" ? base : `${base}?view=${v}`}
            aria-current={v === view ? "page" : undefined}
            className={cn(
              "border-border flex h-9 items-center rounded-full border px-4 text-sm font-medium",
              v === view
                ? "bg-ink text-ink-foreground border-transparent"
                : "hover:bg-surface-muted",
            )}
          >
            {t(`views.${v}`)}
          </Link>
        ))}
      </nav>

      {(runRows ?? []).length === 0 ? (
        <EmptyState icon={ClipboardList} title={t(`none.${view}`)} body={t("noneBody")} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-border divide-y">
              {(runRows ?? []).map((run) => (
                <li key={run.id}>
                  <Link
                    href={`${base}/runs/${run.id}`}
                    className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate font-semibold">
                        {templateName.get(run.template_id)}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={RUN_STATUS_TONE[run.status]}>
                          {t(`statuses.${run.status}`)}
                        </Badge>
                        {run.status !== "in_progress" ? (
                          <ScoreBadge
                            pct={run.score_pct}
                            passed={run.passed}
                            criticalFailed={run.critical_failed}
                          />
                        ) : null}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {[
                          site.get(run.location_id),
                          displayName(people, run.started_by),
                          formatDateTime(run.submitted_at ?? run.started_at),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
