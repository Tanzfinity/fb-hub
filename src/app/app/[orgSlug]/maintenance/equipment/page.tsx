import { propertyLimits } from "@/core/property-limits";
import { workspaceAt } from "@/core/department-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Plus, Wrench } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { MaintenanceTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { getCurrentProperty } from "@/core/properties";
import { importFoodSafetyEquipment } from "@/modules/maintenance/actions";
import { OPEN_STATUSES } from "@/modules/maintenance/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("maintenance.register");
  return { title: t("title") };
}

export default async function EquipmentPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/maintenance/equipment">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "maintenance");
  const t = await getTranslations("maintenance");
  const base = `/app/${ws.organisation.slug}/maintenance`;
  const showArchived = sp.archived === "1";

  const supabase = await createClient();
  const [{ current }, limits] = await Promise.all([getCurrentProperty(ws), propertyLimits(ws)]);
  const { ws: here, limited } = workspaceAt(ws, limits, current?.id ?? null);
  const manager = can(here, "maintenance.manage");
  let assetsQuery = supabase
    .from("mt_assets")
    .select("id, name, category, location_detail, next_service_on, warranty_until, archived_at")
    .eq("organisation_id", ws.organisation.id)
    .order("name")
    .limit(1000);
  if (current) assetsQuery = assetsQuery.eq("location_id", current.id);
  if (!showArchived) assetsQuery = assetsQuery.is("archived_at", null);
  let jobsQuery = supabase
    .from("mt_jobs")
    .select("asset_id")
    .eq("organisation_id", ws.organisation.id)
    .in("status", [...OPEN_STATUSES])
    .not("asset_id", "is", null)
    .limit(1000);
  if (current) jobsQuery = jobsQuery.eq("location_id", current.id);
  const [{ data: assets, error: assetsError }, { data: openJobs, error: jobsError }] =
    await Promise.all([assetsQuery, jobsQuery]);
  const openCount = new Map<string, number>();
  for (const j of openJobs ?? []) {
    if (j.asset_id) openCount.set(j.asset_id, (openCount.get(j.asset_id) ?? 0) + 1);
  }
  const today = londonToday();
  const fsOn = ws.enabledModules.has("food_safety");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={current?.name ?? ws.organisation.name}
        title={t("register.title")}
        description={t("register.description")}
        actions={
          manager ? (
            <Button asChild variant="accent">
              <Link href={`${base}/equipment/new`}>
                <Plus aria-hidden />
                {t("register.add")}
              </Link>
            </Button>
          ) : undefined
        }
      />
      <MaintenanceTabs ws={ws} />
      {limited("maintenance") ? (
        <DepartmentLimit area="maintenance" failed={limits.failed} />
      ) : null}

      {assetsError || jobsError ? <Alert tone="danger">{t("register.loadFailed")}</Alert> : null}

      {manager && fsOn ? (
        <ActionForm action={importFoodSafetyEquipment} className="sm:flex-row sm:items-center">
          <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
          <SubmitButton size="sm" variant="secondary">
            {t("register.import")}
          </SubmitButton>
          <p className="text-muted-foreground text-sm">{t("register.importHint")}</p>
        </ActionForm>
      ) : null}

      {assetsError ? null : !assets?.length ? (
        <EmptyState
          icon={Wrench}
          title={t("register.none")}
          body={t("register.noneBody")}
          action={
            manager ? (
              <Button asChild variant="accent">
                <Link href={`${base}/equipment/new`}>
                  <Plus aria-hidden />
                  {t("register.add")}
                </Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-border divide-y">
              {assets.map((a) => {
                const jobs = openCount.get(a.id) ?? 0;
                const serviceOverdue = a.next_service_on !== null && a.next_service_on < today;
                return (
                  <li key={a.id}>
                    <Link
                      href={`${base}/equipment/${a.id}`}
                      className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="truncate font-semibold">{a.name}</span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Badge>{t(`categories.${a.category}`)}</Badge>
                          {jobs ? (
                            <Badge tone="warning">{t("register.openJobs", { count: jobs })}</Badge>
                          ) : null}
                          {serviceOverdue ? (
                            <Badge tone="danger">{t("register.serviceOverdue")}</Badge>
                          ) : null}
                          {a.archived_at ? <Badge>{t("register.archived")}</Badge> : null}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {[
                            a.location_detail,
                            a.next_service_on && !serviceOverdue
                              ? t("register.nextService", { date: formatDate(a.next_service_on) })
                              : null,
                            a.warranty_until && a.warranty_until >= today
                              ? t("register.warrantyUntil", {
                                  date: formatDate(a.warranty_until),
                                })
                              : null,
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
      {manager ? (
        <Link
          className="text-muted-foreground self-start text-sm underline"
          href={showArchived ? `${base}/equipment` : `${base}/equipment?archived=1`}
        >
          {showArchived ? t("register.title") : t("register.showArchived")}
        </Link>
      ) : null}
    </div>
  );
}
