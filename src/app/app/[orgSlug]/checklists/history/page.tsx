import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { AlertTriangle, ChevronRight, History } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, isoDateDaysAgo } from "@/core/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("checklists");
  return { title: t("history") };
}

export default async function HistoryPage({
  params,
}: PageProps<"/app/[orgSlug]/checklists/history">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  const t = await getTranslations("checklists");
  const tc = await getTranslations("common");
  const base = `/app/${ws.organisation.slug}/checklists`;
  const since = isoDateDaysAgo(30);

  const supabase = await createClient();
  const { data: runs } = await supabase
    .from("checklist_runs")
    .select("id, template_id, location_id, run_date, status, completed_at, completed_by")
    .eq("organisation_id", ws.organisation.id)
    .gte("run_date", since)
    .order("run_date", { ascending: false })
    .order("started_at", { ascending: false })
    .limit(200);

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
    templateIds.length
      ? supabase.from("checklist_templates").select("id, name").in("id", templateIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
    runIds.length
      ? supabase
          .from("checklist_responses")
          .select("run_id")
          .in("run_id", runIds)
          .eq("is_out_of_range", true)
      : Promise.resolve({ data: [] as { run_id: string }[] }),
    userIds.length
      ? supabase.from("profiles").select("id, full_name, preferred_name").in("id", userIds)
      : Promise.resolve({
          data: [] as {
            id: string;
            full_name: string | null;
            preferred_name: string | null;
          }[],
        }),
    runIds.length
      ? supabase.from("checklist_verifications").select("run_id").in("run_id", runIds)
      : Promise.resolve({ data: [] as { run_id: string }[] }),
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
      <Card>
        <CardContent className="pt-5 sm:pt-6">
          {!runs?.length ? (
            <EmptyState icon={History} title={t("noHistory")} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {runs.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`${base}/runs/${r.id}`}
                    className="hover:bg-surface-muted -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="font-semibold">{name.get(r.template_id) ?? "—"}</span>
                      <span className="text-muted-foreground text-sm">
                        {formatDate(r.run_date)} · {site.get(r.location_id)}
                        {r.completed_at
                          ? ` · ${t("completedAtBy", { time: formatDateTime(r.completed_at), name: person.get(r.completed_by ?? "") ?? "" })}`
                          : ""}
                      </span>
                    </span>
                    {flags.get(r.id) ? (
                      <Badge tone="danger">
                        <AlertTriangle aria-hidden />
                        {t("flagged", { count: flags.get(r.id)! })}
                      </Badge>
                    ) : null}
                    {countersigned.has(r.id) ? (
                      <Badge tone="info">{t("countersign.badge")}</Badge>
                    ) : null}
                    <Badge tone={r.status === "completed" ? "success" : "info"}>
                      {r.status === "completed" ? t("status.completed") : t("status.inProgress")}
                    </Badge>
                    <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
