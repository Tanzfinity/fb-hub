import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Megaphone, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { IncidentTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { getCurrentProperty } from "@/core/properties";
import { cn } from "@/lib/utils";
import { SEVERITY_TONE, STATUS_TONE } from "@/modules/incidents/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("incidents");
  return { title: t("title") };
}

const VIEWS = ["active", "resolved", "mine"] as const;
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
    .limit(view === "active" ? 1000 : 100);
  if (view === "mine") {
    query = query.or(`reported_by.eq.${ws.user.id},assigned_to.eq.${ws.user.id}`);
  } else {
    if (current) query = query.eq("location_id", current.id);
    query = view === "resolved" ? query.eq("status", "resolved") : query.neq("status", "resolved");
  }
  const [{ data: issues }, people, { data: locations }] = await Promise.all([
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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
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
      />
      <IncidentTabs ws={ws} />

      {manager ? (
        <nav aria-label={t("viewsLabel")} className="flex flex-wrap gap-2">
          {VIEWS.map((v) => (
            <Link
              key={v}
              href={v === "active" ? base : `${base}?view=${v}`}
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
      ) : null}

      {sorted.length === 0 ? (
        <EmptyState
          icon={TriangleAlert}
          title={view === "mine" ? t("noneMine") : t("none")}
          body={t("noneBody")}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-border divide-y">
              {sorted.map((issue) => (
                <li key={issue.id}>
                  <Link
                    href={`${base}/${issue.id}`}
                    className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate font-semibold">{issue.title}</span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={SEVERITY_TONE[issue.severity as keyof typeof SEVERITY_TONE]}>
                          {t(`severities.${issue.severity}`)}
                        </Badge>
                        <Badge tone={STATUS_TONE[issue.status as keyof typeof STATUS_TONE]}>
                          {t(`statuses.${issue.status}`)}
                        </Badge>
                        <Badge>
                          {issue.food_category
                            ? `${t(`kinds.${issue.kind}`)} · ${t(`foodCategories.${issue.food_category}`)}`
                            : t(`kinds.${issue.kind}`)}
                        </Badge>
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {[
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
    </div>
  );
}
