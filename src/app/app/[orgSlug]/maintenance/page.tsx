import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimit } from "@/components/department-limit";
import { workspaceAt } from "@/core/department-limits";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { CalendarCog, Wrench } from "lucide-react";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { MaintenanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeopleEver } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { getCurrentProperty } from "@/core/properties";
import {
  OPEN_STATUSES,
  PRIORITY_RANK,
  PRIORITY_TONE,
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
      listPeopleEver(ws),
      loaded(
        supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
      ),
      loaded(
        supabase.from("mt_assets").select("id, name").eq("organisation_id", ws.organisation.id),
      ),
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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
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
      />
      <MaintenanceTabs ws={ws} view={view} />
      {limited("maintenance") ? (
        <DepartmentLimit area="maintenance" failed={limits.failed} />
      ) : null}

      {jobsError ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}

      <div id="jobs" className="scroll-mt-24">
        {jobsError ? null : sorted.length === 0 ? (
          <EmptyState
            icon={Wrench}
            title={
              view === "mine" ? t("noneMine") : view === "closed" ? t("noneClosed") : t("none")
            }
            body={t("noneBody")}
          />
        ) : (
          <ListRows title={t(`views.${view}`)} count={sorted.length}>
            {sorted.map((job) => {
              const late = isOpen(job.status) && job.due_on !== null && job.due_on < today;
              return (
                <ListRow
                  key={job.id}
                  href={`${base}/${job.id}`}
                  title={job.title}
                  tone={late ? "danger" : "accent"}
                  fullTitle
                  meta={[
                    late ? t("overdue") : null,
                    t(`statuses.${job.status}`),
                    t(`kinds.${job.kind}`),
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
                  status={{
                    label: t(`priorities.${job.priority}`),
                    tone: PRIORITY_TONE[job.priority],
                  }}
                />
              );
            })}
          </ListRows>
        )}
      </div>
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
