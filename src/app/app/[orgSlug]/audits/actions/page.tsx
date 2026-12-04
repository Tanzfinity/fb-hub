import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight, ListChecks } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AuditsTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import { ACTION_STATUS_TONE } from "@/modules/audits/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("audits");
  return { title: t("actionsTitle") };
}

const VIEWS = ["open", "mine", "closed"] as const;
type View = (typeof VIEWS)[number];

export default async function AuditActionsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/audits/actions">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "audits");
  const t = await getTranslations("audits");
  const base = `/app/${ws.organisation.slug}/audits`;
  const requested = typeof sp.view === "string" ? sp.view : "";
  const view: View = (VIEWS as readonly string[]).includes(requested)
    ? (requested as View)
    : "open";

  const supabase = await createClient();
  const { current, properties } = await getCurrentProperty(ws);
  let query = supabase
    .from("au_actions")
    .select("id, location_id, title, critical, assigned_to, due_on, status, closed_at, created_at")
    .eq("organisation_id", ws.organisation.id);
  if (view === "mine") {
    query = query.eq("assigned_to", ws.user.id).eq("status", "open").order("due_on").limit(500);
  } else {
    if (current) query = query.eq("location_id", current.id);
    query =
      view === "closed"
        ? query
            .in("status", ["done", "cancelled"])
            .order("closed_at", { ascending: false })
            .limit(100)
        : query.eq("status", "open").order("due_on").order("id").limit(500);
  }
  const [{ data: actions }, people] = await Promise.all([query, listPeople(ws)]);
  const site = new Map(properties.map((p) => [p.id, p.name]));
  const today = londonToday();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("actionsTitle")}
        description={t("actionsDescription")}
      />
      <AuditsTabs ws={ws} />

      <nav aria-label={t("viewsLabel")} className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link
            key={v}
            href={v === "open" ? `${base}/actions` : `${base}/actions?view=${v}`}
            aria-current={v === view ? "page" : undefined}
            className={cn(
              "border-border flex h-9 items-center rounded-full border px-4 text-sm font-medium",
              v === view
                ? "bg-ink text-ink-foreground border-transparent"
                : "hover:bg-surface-muted",
            )}
          >
            {t(`actionViews.${v}`)}
          </Link>
        ))}
      </nav>

      {(actions ?? []).length === 0 ? (
        <EmptyState icon={ListChecks} title={t(`noActions.${view}`)} body={t("noActionsBody")} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-border divide-y">
              {(actions ?? []).map((a) => {
                const overdue = a.status === "open" && a.due_on < today;
                return (
                  <li key={a.id}>
                    <Link
                      href={`${base}/actions/${a.id}`}
                      className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="truncate font-semibold">{a.title}</span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={ACTION_STATUS_TONE[a.status]}>
                            {t(`actionStatuses.${a.status}`)}
                          </Badge>
                          {a.critical ? <Badge tone="danger">{t("critical")}</Badge> : null}
                          {overdue ? <Badge tone="danger">{t("overdue")}</Badge> : null}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {[
                            site.get(a.location_id),
                            displayName(people, a.assigned_to),
                            a.status === "open"
                              ? t("dueOn", { date: formatDate(a.due_on) })
                              : formatDateTime(a.closed_at),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                      <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
