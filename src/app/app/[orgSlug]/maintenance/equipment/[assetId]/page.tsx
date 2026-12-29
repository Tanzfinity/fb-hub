import { propertyLimits } from "@/core/property-limits";
import { workspaceAt } from "@/core/department-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { BoxBody, FACT_UNDER, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { formatPence } from "@/core/money";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { saveAsset, setAssetArchived } from "@/modules/maintenance/actions";
import { AssetFields } from "@/modules/maintenance/components/asset-fields";
import { STATUS_TONE } from "@/modules/maintenance/constants";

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
    loaded(
      supabase
        .from("mt_assets")
        .select("*")
        .eq("id", assetId)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    ),
    loaded(
      supabase
        .from("mt_jobs")
        .select("id, kind, title, priority, status, reported_at, fixed_at")
        .eq("asset_id", assetId)
        .eq("organisation_id", ws.organisation.id)
        .order("reported_at", { ascending: false })
        .limit(200),
    ),
  ]);
  if (!asset) notFound();
  const limits = await propertyLimits(ws);
  const { ws: here, limited } = workspaceAt(ws, limits, asset.location_id);
  const manager = can(here, "maintenance.manage");
  const [{ data: location }, costs] = await Promise.all([
    loaded(supabase.from("locations").select("name").eq("id", asset.location_id).maybeSingle()),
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
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `${base}/equipment`, label: t("register.title") }}
        eyebrow={[location?.name, asset.archived_at ? t("register.archived") : null]
          .filter(Boolean)
          .join(" · ")}
        title={asset.name}
        actions={
          asset.archived_at ? undefined : (
            <>
              {manager ? (
                <Button asChild variant="secondary">
                  <Link href={`${base}/new?kind=service&asset=${asset.id}`}>
                    {t("register.planService")}
                  </Link>
                </Button>
              ) : null}
              {can(ws, "maintenance.report") ? (
                <Button asChild>
                  <Link href={`${base}/new?asset=${asset.id}`}>{t("register.reportFault")}</Link>
                </Button>
              ) : null}
            </>
          )
        }
      />
      {created ? <Alert tone="success">{t("register.created")}</Alert> : null}

      <TintBox heading="h2" title={t("details")} tone="peach">
        <FactRows
          phoneFit
          className={FACT_UNDER}
          facts={[
            asset.next_service_on
              ? {
                  label: t("register.nextServiceOn"),
                  value: serviceOverdue
                    ? `${t("register.serviceOverdue")} · ${formatDate(asset.next_service_on)}`
                    : formatDate(asset.next_service_on),
                  alert: serviceOverdue,
                }
              : null,
            ...facts.map(([label, value]) => (value ? { label, value } : null)),
            spent > 0 ? { label: t("cost"), value: formatPence(spent) } : null,
          ]}
        />
        {asset.notes ? (
          <BoxBody>
            <p className="break-words whitespace-pre-wrap">{asset.notes}</p>
          </BoxBody>
        ) : null}
      </TintBox>

      {jobs?.length ? (
        <ListRows title={t("register.history")} count={jobs.length} tone="mauve">
          {jobs.map((j) => (
            <ListRow
              phoneFit
              key={j.id}
              href={`${base}/${j.id}`}
              title={j.title}
              fullTitle
              meta={[
                t(`kinds.${j.kind}`),
                t(`priorities.${j.priority}`),
                formatDateTime(j.fixed_at ?? j.reported_at),
                cost.has(j.id) ? formatPence(cost.get(j.id)!) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              status={{ label: t(`statuses.${j.status}`), tone: STATUS_TONE[j.status] }}
            />
          ))}
        </ListRows>
      ) : (
        <TintBox
          heading="h2"
          title={t("register.history")}
          tone="mauve"
          description={t("register.noHistory")}
        />
      )}

      {limited("maintenance") ? (
        <DepartmentLimit area="maintenance" failed={limits.failed} />
      ) : null}
      {costs.error ? <Alert tone="danger">{tl("costFailed")}</Alert> : null}
      {manager ? (
        <TintBox heading="h2" title={t("register.manageTitle")} tone="cream">
          <OpenRows>
            <OpenRow title={t("register.changeDetails")}>
              <ActionForm action={saveAsset}>
                <input type="hidden" name="orgSlug" value={slug} />
                <AssetFields values={asset} />
                <SubmitButton variant="secondary" className="self-start">
                  {t("register.save")}
                </SubmitButton>
              </ActionForm>
            </OpenRow>
          </OpenRows>
          <BoxBody>
            <ActionForm action={setAssetArchived}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="assetId" value={asset.id} />
              <input type="hidden" name="archive" value={asset.archived_at ? "0" : "1"} />
              <SubmitButton variant="secondary" className="self-start">
                {asset.archived_at ? t("register.restore") : t("register.archive")}
              </SubmitButton>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}
      <p className="text-muted-foreground text-sm">{t("disclaimer")}</p>
    </div>
  );
}
