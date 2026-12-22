import { propertyLimits } from "@/core/property-limits";
import { workspaceAt } from "@/core/department-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { CalendarCog, ChevronRight, Wrench } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { formatPence } from "@/core/money";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { saveAsset, setAssetArchived } from "@/modules/maintenance/actions";
import { AssetFields } from "@/modules/maintenance/components/asset-fields";
import { PRIORITY_TONE, STATUS_TONE } from "@/modules/maintenance/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("maintenance.register");
  return { title: t("title") };
}

export default async function EquipmentDetailPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/maintenance/equipment/[assetId]">) {
  const { orgSlug, assetId } = await params;
  const { created } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "maintenance");
  if (!uuidSchema.safeParse(assetId).success) notFound();
  const t = await getTranslations("maintenance");
  const tl = await getTranslations("departmentLimits");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/maintenance`;

  const supabase = await createClient();
  const [{ data: asset }, { data: jobs }] = await Promise.all([
    supabase
      .from("mt_assets")
      .select("*")
      .eq("id", assetId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
    supabase
      .from("mt_jobs")
      .select("id, kind, title, priority, status, reported_at, fixed_at")
      .eq("asset_id", assetId)
      .eq("organisation_id", ws.organisation.id)
      .order("reported_at", { ascending: false })
      .limit(200),
  ]);
  if (!asset) notFound();
  const limits = await propertyLimits(ws);
  const { ws: here, limited } = workspaceAt(ws, limits, asset.location_id);
  const manager = can(here, "maintenance.manage");
  const [{ data: location }, costs] = await Promise.all([
    supabase.from("locations").select("name").eq("id", asset.location_id).maybeSingle(),
    // Costs are kept apart from the jobs: only the people who manage repairs here read them.
    manager && jobs?.length
      ? supabase
          .from("mt_job_costs")
          .select("job_id, cost_pence")
          .eq("organisation_id", ws.organisation.id)
          .is("note_id", null)
          .in(
            "job_id",
            jobs.map((j) => j.id),
          )
      : Promise.resolve({ data: null, error: null }),
  ]);
  const cost = new Map((costs.data ?? []).map((c) => [c.job_id, c.cost_pence]));

  const today = londonToday();
  const serviceOverdue = asset.next_service_on !== null && asset.next_service_on < today;
  const spent = (jobs ?? []).reduce((sum, j) => sum + (cost.get(j.id) ?? 0), 0);
  const facts: [string, string | null][] = [
    [t("register.fields.category"), t(`categories.${asset.category}`)],
    [t("register.fields.locationDetail"), asset.location_detail],
    [t("register.fields.make"), asset.make],
    [t("register.fields.model"), asset.model],
    [t("register.fields.serialNumber"), asset.serial_number],
    [t("register.fields.purchasedOn"), formatDate(asset.purchased_on) || null],
    [t("register.fields.warrantyUntil"), formatDate(asset.warranty_until) || null],
    [t("register.fields.lastServicedOn"), formatDate(asset.last_serviced_on) || null],
    [
      t("register.fields.contractorName"),
      [asset.contractor_name, asset.contractor_phone, asset.contractor_email]
        .filter(Boolean)
        .join(" · ") || null,
    ],
    [t("register.fsLink"), asset.fs_equipment_id ? t("register.linkedFridge") : null],
  ];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `${base}/equipment`, label: t("register.title") }}
        eyebrow={location?.name}
        title={asset.name}
        actions={
          asset.archived_at ? undefined : (
            <>
              {manager ? (
                <Button asChild variant="secondary">
                  <Link href={`${base}/new?kind=service&asset=${asset.id}`}>
                    <CalendarCog aria-hidden />
                    {t("register.planService")}
                  </Link>
                </Button>
              ) : null}
              {can(ws, "maintenance.report") ? (
                <Button asChild variant="accent">
                  <Link href={`${base}/new?asset=${asset.id}`}>
                    <Wrench aria-hidden />
                    {t("register.reportFault")}
                  </Link>
                </Button>
              ) : null}
            </>
          )
        }
      />
      {created ? <Alert tone="success">{t("register.created")}</Alert> : null}

      <div className="flex flex-wrap gap-2">
        {asset.next_service_on ? (
          <Badge tone={serviceOverdue ? "danger" : "info"}>
            {serviceOverdue
              ? t("register.serviceOverdue")
              : t("register.nextService", { date: formatDate(asset.next_service_on) })}
          </Badge>
        ) : null}
        {asset.archived_at ? <Badge>{t("register.archived")}</Badge> : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("details")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {facts
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            {spent > 0 ? (
              <div>
                <dt className="text-muted-foreground">{t("cost")}</dt>
                <dd className="font-medium">{formatPence(spent)}</dd>
              </div>
            ) : null}
          </dl>
          {asset.notes ? <p className="text-sm whitespace-pre-wrap">{asset.notes}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("register.history")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {jobs?.length ? (
            <ul className="divide-border divide-y">
              {jobs.map((j) => (
                <li key={j.id}>
                  <Link
                    href={`${base}/${j.id}`}
                    className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate font-semibold">{j.title}</span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={STATUS_TONE[j.status]}>{t(`statuses.${j.status}`)}</Badge>
                        <Badge tone={PRIORITY_TONE[j.priority]}>
                          {t(`priorities.${j.priority}`)}
                        </Badge>
                        <Badge>{t(`kinds.${j.kind}`)}</Badge>
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {[
                          formatDateTime(j.fixed_at ?? j.reported_at),
                          cost.has(j.id) ? formatPence(cost.get(j.id)!) : null,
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
          ) : (
            <p className="text-muted-foreground px-6 pb-6 text-sm">{t("register.noHistory")}</p>
          )}
        </CardContent>
      </Card>

      {limited("maintenance") ? (
        <DepartmentLimit area="maintenance" failed={limits.failed} />
      ) : null}
      {costs.error ? <Alert tone="danger">{tl("costFailed")}</Alert> : null}
      {manager ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("register.editTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <ActionForm action={saveAsset}>
              <input type="hidden" name="orgSlug" value={slug} />
              <AssetFields values={asset} />
              <SubmitButton className="self-start">{t("register.save")}</SubmitButton>
            </ActionForm>
            <ActionForm action={setAssetArchived}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="assetId" value={asset.id} />
              <input type="hidden" name="archive" value={asset.archived_at ? "0" : "1"} />
              <SubmitButton size="sm" variant="secondary" className="self-start">
                {asset.archived_at ? t("register.restore") : t("register.archive")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
