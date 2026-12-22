import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimitPage } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { saveAsset } from "@/modules/maintenance/actions";
import { AssetFields } from "@/modules/maintenance/components/asset-fields";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("maintenance.register");
  return { title: t("add") };
}

export default async function NewEquipmentPage({
  params,
}: PageProps<"/app/[orgSlug]/maintenance/equipment/new">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "maintenance");
  if (!can(ws, "maintenance.manage")) notFound();
  const t = await getTranslations("maintenance");
  const [{ current, properties: all }, limits] = await Promise.all([
    getCurrentProperty(ws),
    propertyLimits(ws),
  ]);
  const properties = all.filter((p) => limits.covers("maintenance", p.id));
  if (all.length > 0 && properties.length === 0)
    return (
      <DepartmentLimitPage
        back={{
          href: `/app/${ws.organisation.slug}/maintenance/equipment`,
          label: t("register.title"),
        }}
        title={t("register.add")}
        area="maintenance"
        failed={limits.failed}
      />
    );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{
          href: `/app/${ws.organisation.slug}/maintenance/equipment`,
          label: t("register.title"),
        }}
        title={t("register.add")}
        description={t("register.description")}
      />
      {!properties.length ? (
        <Alert tone="info">{t("noLocations")}</Alert>
      ) : (
        <ActionForm action={saveAsset}>
          <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
          <AssetFields
            locations={properties.map(({ id, name }) => ({ id, name }))}
            defaultLocationId={properties.find((p) => p.id === current?.id)?.id ?? null}
          />
          <SubmitButton className="self-start">{t("register.save")}</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
