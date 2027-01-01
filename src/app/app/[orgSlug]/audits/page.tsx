import { monthView, monthWords } from "@/core/month-view";
import { MonthSteps } from "@/components/app-shell/month-steps";
import { fetchRecent } from "@/lib/supabase/fetch-all";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { overdue } from "@/core/hero-figures";
import { AuditsTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { LinkTabs } from "@/components/ui/link-tabs";
import { Label, Select } from "@/components/ui/form-controls";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeople, listPeopleEver } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime, londonToday } from "@/core/time";
import { startAudit } from "@/modules/audits/actions";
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
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/audits`;
  const manager = can(ws, "audits.manage");
  const requested = typeof sp.view === "string" ? sp.view : "";
  const view: View = (VIEWS as readonly string[]).includes(requested)
    ? (requested as View)
    : "recent";

  const supabase = await createClient();
  const { current, properties } = await getCurrentProperty(ws);
  const months = monthView({
    month: view === "recent" ? sp.month : undefined,
    since: ws.organisation.created_at,
    path: base,
  });
  const { month } = months;
  const runs = fetchRecent(month ? null : 100, (a, b) => {
    let q = supabase
      .from("au_runs")
      .select(
        "id, location_id, template_id, status, started_by, started_at, submitted_at, score_pct, passed, critical_failed",
      )
      .eq("organisation_id", ws.organisation.id);
    if (current) q = q.eq("location_id", current.id);
    if (month) q = q.gte("submitted_at", month.from).lt("submitted_at", month.to);
    return (
      view === "in_progress"
        ? q.eq("status", "in_progress").order("started_at", { ascending: false })
        : view === "awaiting"
          ? q.eq("status", "submitted").order("submitted_at", { ascending: true })
          : q.in("status", ["submitted", "approved"]).order("submitted_at", { ascending: false })
    )
      .order("id")
      .range(a, b);
  });

  const [{ data: schedule }, { data: runRows }, { data: templates }, people] = await Promise.all([
    loaded(supabase.rpc("au_schedule", { p_organisation_id: ws.organisation.id })),
    loaded(runs),
    loaded(
      supabase
        .from("au_templates")
        .select("id, name, location_id, archived_at, current_version_id")
        .eq("organisation_id", ws.organisation.id)
        .order("name"),
    ),
    month ? listPeopleEver(ws) : listPeople(ws),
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
  // The same rule as startAudit and au_start_run.
  const mayStart = manager || can(ws, "audits.conduct");
  const adding = mayStart && sp.new === "1";
  const startable = (templates ?? []).filter((tpl) => !tpl.archived_at && tpl.current_version_id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t(
          manager ? "descriptionManager" : mayStart ? "descriptionStaff" : "descriptionReader",
        )}
        actions={
          adding || !mayStart ? undefined : (
            <Button asChild>
              <Link href={`${base}?new=1`}>{t("startTitle")}</Link>
            </Button>
          )
        }
      />
      <AuditsTabs ws={ws} />

      {adding ? (
        <TintBox heading="h2" tone="mauve" title={t("startTitle")} description={t("startHint")}>
          <BoxBody>
            {startable.length === 0 ? (
              <>
                <p>{manager ? t("noTemplatesManager") : t("noTemplatesStaff")}</p>
                <div className="flex flex-wrap gap-2">
                  {manager ? (
                    <Button asChild variant="secondary">
                      <Link href={`${base}/templates`}>{t("templates.title")}</Link>
                    </Button>
                  ) : null}
                  <Button asChild variant="secondary">
                    <Link href={base}>{tc("cancel")}</Link>
                  </Button>
                </div>
              </>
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
                <div className="flex flex-wrap gap-2">
                  <SubmitButton>{t("start")}</SubmitButton>
                  <Button asChild variant="secondary">
                    <Link href={base}>{tc("cancel")}</Link>
                  </Button>
                </div>
              </ActionForm>
            )}
          </BoxBody>
        </TintBox>
      ) : null}

      {due.length === 0 ? (
        <TintBox heading="h2" id="due" tone="peach" title={t("dueTitle")} count={0}>
          <EmptyState title={t("noneDue")} />
        </TintBox>
      ) : (
        <ListRows
          id="due"
          title={t("dueTitle")}
          count={
            <>
              {due.length}
              {late.length ? (
                <span className="font-bold text-(--danger-text)">
                  {" "}
                  · {t("overdueCount", { count: late.length })}
                </span>
              ) : null}
            </>
          }
          description={t("dueHint")}
        >
          {due.map((s) => (
            <ActionRow
              key={`${s.template_id}-${s.location_id}`}
              title={s.template_name}
              meta={[
                current ? null : s.location_name,
                s.last_submitted_at
                  ? t("lastDone", { date: formatDate(s.last_submitted_at.slice(0, 10)) })
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              word={
                s.in_progress_run
                  ? t("statuses.in_progress")
                  : t("dueOn", { date: formatDate(s.next_due_on) })
              }
              alert={!s.in_progress_run && s.next_due_on < today}
            >
              {s.in_progress_run ? (
                <Button asChild variant="secondary" className="self-start md:self-auto">
                  <Link href={`${base}/runs/${s.in_progress_run}`}>{t("open")}</Link>
                </Button>
              ) : mayStart ? (
                <ActionForm action={startAudit}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="templateId" value={s.template_id} />
                  <input type="hidden" name="locationId" value={s.location_id} />
                  <ClientIdField />
                  <SubmitButton variant="secondary" className="self-start">
                    {t("start")}
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </ActionRow>
          ))}
        </ListRows>
      )}

      <LinkTabs
        label={t("viewsLabel")}
        tabs={VIEWS.map((v) => ({
          href: v === "recent" ? base : `${base}?view=${v}`,
          label: t(`views.${v}`),
          active: v === view,
        }))}
      />

      {view === "recent" ? <MonthSteps view={months} /> : null}
      {(runRows ?? []).length === 0 ? (
        <TintBox heading="h2" tone="cream" title={t(`views.${view}`)} count={0}>
          <EmptyState
            title={month ? tc("months.none") : t(`none.${view}`)}
            body={month ? undefined : t("noneBody")}
          />
        </TintBox>
      ) : (
        <ListRows
          title={month ? monthWords(month.first) : t(`views.${view}`)}
          tone="cream"
          count={runRows?.length}
        >
          {(runRows ?? []).map((run) => (
            <ListRow
              key={run.id}
              href={`${base}/runs/${run.id}`}
              fullTitle
              title={templateName.get(run.template_id)}
              meta={[
                // Said only where the list holds more than one kind.
                view === "recent" ? t(`statuses.${run.status}`) : null,
                site.get(run.location_id),
                displayName(people, run.started_by),
                formatDateTime(run.submitted_at ?? run.started_at),
              ]
                .filter(Boolean)
                .join(" · ")}
              trailing={
                run.status !== "in_progress" ? (
                  <span className="max-w-[45%] text-right [&_[data-badge]]:whitespace-normal">
                    <ScoreBadge
                      pct={run.score_pct}
                      passed={run.passed}
                      criticalFailed={run.critical_failed}
                    />
                  </span>
                ) : null
              }
            />
          ))}
        </ListRows>
      )}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
