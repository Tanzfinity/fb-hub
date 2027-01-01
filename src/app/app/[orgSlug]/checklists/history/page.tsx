import { monthView, monthWords } from "@/core/month-view";
import { MonthSteps } from "@/components/app-shell/month-steps";
import { fetchAll, fetchInChunks } from "@/lib/supabase/fetch-all";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, isoDateDaysAgo } from "@/core/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("checklists");
  return { title: t("history") };
}

export default async function HistoryPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/checklists/history">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  const t = await getTranslations("checklists");
  const tc = await getTranslations("common");
  const base = `/app/${ws.organisation.slug}/checklists`;
  // The last 30 days, or one month: back to when the business started.
  const months = monthView({
    month: (await searchParams).month,
    since: ws.organisation.created_at,
    path: `${base}/history`,
  });
  const { month } = months;

  const supabase = await createClient();
  const { data: runs } = await loaded(
    fetchAll((a, b) => {
      const q = supabase
        .from("checklist_runs")
        .select("id, template_id, location_id, run_date, status, completed_at, completed_by")
        .eq("organisation_id", ws.organisation.id)
        .gte("run_date", month ? month.first : isoDateDaysAgo(30));
      return (month ? q.lt("run_date", month.after) : q)
        .order("run_date", { ascending: false })
        .order("started_at", { ascending: false })
        .order("id")
        .range(a, b);
    }),
  );

  const runIds = (runs ?? []).map((r) => r.id);
  const templateIds = [...new Set((runs ?? []).map((r) => r.template_id))];
  const userIds = [
    ...new Set((runs ?? []).map((r) => r.completed_by).filter((x): x is string => !!x)),
  ];
  const [
    { data: templates },
    { data: locations },
    { data: flagged },
    { data: people },
    { data: verified },
  ] = await Promise.all([
    loaded(
      templateIds.length
        ? supabase.from("checklist_templates").select("id, name").in("id", templateIds)
        : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    ),
    loaded(supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id)),
    loaded(
      fetchInChunks(runIds, 100, (ids) =>
        fetchAll((a, b) =>
          supabase
            .from("checklist_responses")
            .select("run_id")
            .in("run_id", ids)
            .eq("is_out_of_range", true)
            .order("id")
            .range(a, b),
        ),
      ),
    ),
    loaded(
      userIds.length
        ? supabase.from("profiles").select("id, full_name, preferred_name").in("id", userIds)
        : Promise.resolve({
            data: [] as {
              id: string;
              full_name: string | null;
              preferred_name: string | null;
            }[],
          }),
    ),
    loaded(
      fetchInChunks(runIds, 100, (ids) =>
        supabase.from("checklist_verifications").select("run_id").in("run_id", ids),
      ),
    ),
  ]);
  const countersigned = new Set((verified ?? []).map((v) => v.run_id));
  const name = new Map((templates ?? []).map((x) => [x.id, x.name]));
  const site = new Map((locations ?? []).map((x) => [x.id, x.name]));
  const person = new Map(
    (people ?? []).map((p) => [p.id, p.preferred_name || p.full_name || tc("unnamedColleague")]),
  );
  const flags = new Map<string, number>();
  for (const f of flagged ?? []) flags.set(f.run_id, (flags.get(f.run_id) ?? 0) + 1);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("backToToday") }}
        title={t("history")}
        description={t("historyDescription")}
      />
      <MonthSteps view={months} />
      {!runs?.length ? (
        <EmptyState title={month ? tc("months.none") : t("noHistory")} />
      ) : (
        <ListRows title={month ? monthWords(month.first) : t("historyLast30")} count={runs.length}>
          {runs.map((r) => (
            <ListRow
              key={r.id}
              href={`${base}/runs/${r.id}`}
              title={name.get(r.template_id) ?? "—"}
              fullTitle
              phoneFit
              meta={
                <>
                  {formatDate(r.run_date)} · {site.get(r.location_id)}
                  {r.completed_at
                    ? ` · ${t("completedAtBy", { time: formatDateTime(r.completed_at), name: person.get(r.completed_by ?? "") ?? tc("formerColleague") })}`
                    : ""}
                </>
              }
              trailing={
                <>
                  {flags.get(r.id) ? (
                    <Badge tone="danger">{t("flagged", { count: flags.get(r.id)! })}</Badge>
                  ) : null}
                  {countersigned.has(r.id) ? <Badge>{t("countersign.badge")}</Badge> : null}
                </>
              }
              status={
                r.status === "completed"
                  ? { label: t("status.completed"), tone: "success" }
                  : { label: t("status.inProgress"), tone: "info" }
              }
            />
          ))}
        </ListRows>
      )}
    </div>
  );
}
