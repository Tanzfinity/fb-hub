import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { AuditsTabs } from "@/components/app-shell/section-tabs";
import { EmptyState } from "@/components/ui/feedback";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { TintBox } from "@/components/ui/tint-box";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeopleEver } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";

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
  const [{ data: actions }, people] = await Promise.all([loaded(query), listPeopleEver(ws)]);
  const site = new Map(properties.map((p) => [p.id, p.name]));
  const today = londonToday();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("actionsTitle")} description={t("actionsDescription")} />
      <AuditsTabs ws={ws} />

      <LinkTabs
        label={t("viewsLabel")}
        tabs={VIEWS.map((v) => ({
          href: v === "open" ? `${base}/actions` : `${base}/actions?view=${v}`,
          label: t(`actionViews.${v}`),
          active: v === view,
        }))}
      />

      {(actions ?? []).length === 0 ? (
        <TintBox heading="h2" tone="peach" title={t(`actionViews.${view}`)} count={0}>
          <EmptyState title={t(`noActions.${view}`)} body={t("noActionsBody")} />
        </TintBox>
      ) : (
        <ListRows title={t(`actionViews.${view}`)} count={actions?.length}>
          {(actions ?? []).map((a) => {
            const overdue = a.status === "open" && a.due_on < today;
            return (
              <ListRow
                key={a.id}
                href={`${base}/actions/${a.id}`}
                fullTitle
                title={a.title}
                meta={[
                  a.critical ? t("critical") : null,
                  site.get(a.location_id),
                  displayName(people, a.assigned_to),
                  a.status === "open"
                    ? t("dueOn", { date: formatDate(a.due_on) })
                    : formatDateTime(a.closed_at),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                status={
                  overdue
                    ? { label: t("overdue"), tone: "danger" }
                    : { label: t(`actionStatuses.${a.status}`), tone: "neutral" }
                }
              />
            );
          })}
        </ListRows>
      )}
    </div>
  );
}
