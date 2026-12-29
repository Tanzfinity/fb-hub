import { propertyLimits } from "@/core/property-limits";
import { workspaceAt } from "@/core/department-limits";
import { DepartmentLimitPage } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { JobForm } from "@/modules/maintenance/components/job-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("maintenance");
  return { title: t("report") };
}

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default async function NewJobPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/maintenance/new">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "maintenance");
  if (!can(ws, "maintenance.report")) notFound();
  const limits = await propertyLimits(ws);
  const { ws: here, limited } = workspaceAt(ws, limits, null);
  const manager = can(here, "maintenance.manage");
  const kind = str(sp.kind) === "service" && manager ? "service" : "fault";
  const t = await getTranslations("maintenance");
  if (str(sp.kind) === "service" && !manager) {
    if (!limited("maintenance")) notFound();
    return (
      <DepartmentLimitPage
        back={{ href: `/app/${ws.organisation.slug}/maintenance`, label: t("title") }}
        title={t("planService")}
        area="maintenance"
        failed={limits.failed}
      />
    );
  }
  const supabase = await createClient();

  const assetParam = uuidSchema.safeParse(str(sp.asset));
  const sourceType = str(sp.source);
  const sourceId = uuidSchema.safeParse(str(sp.sourceId));

  // Prefill from a handover note or a reported issue, read under RLS.
  const sourceLookup =
    sourceId.success && sourceType === "handover"
      ? supabase
          .from("handover_items")
          .select("id, body, handovers(location_id)")
          .eq("id", sourceId.data)
          .eq("organisation_id", ws.organisation.id)
          .maybeSingle()
      : sourceId.success && sourceType === "incident"
        ? supabase
            .from("incident_reports")
            .select("id, title, description, location_id")
            .eq("id", sourceId.data)
            .eq("organisation_id", ws.organisation.id)
            .maybeSingle()
        : Promise.resolve({ data: null });

  const [{ current, properties: all }, { data: assets }, { data: sourceRow }] = await Promise.all([
    getCurrentProperty(ws),
    loaded(
      supabase
        .from("mt_assets")
        .select("id, name, location_id")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(sourceLookup),
  ]);

  // A service is planned only where this person manages repairs; a fault is reported anywhere.
  const properties =
    kind === "service" ? all.filter((p) => limits.covers("maintenance", p.id)) : all;
  const row = sourceRow as {
    id: string;
    body?: string;
    title?: string;
    description?: string | null;
    location_id?: string;
    handovers?: { location_id: string } | null;
  } | null;
  const source = row ? { type: sourceType as "handover" | "incident", id: row.id } : null;
  const prefillTitle = row ? (row.title ?? (row.body ?? "").split("\n")[0].slice(0, 120)) : "";
  const prefillDetails = row ? (row.description ?? (row.title ? "" : (row.body ?? ""))) : "";
  const asset = assetParam.success ? assets?.find((a) => a.id === assetParam.data) : undefined;
  const defaultLocationId =
    asset?.location_id ?? row?.location_id ?? row?.handovers?.location_id ?? current?.id ?? null;

  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/maintenance`, label: t("title") }}
        title={kind === "service" ? t("planService") : t("report")}
        description={kind === "service" ? t("serviceDescription") : t("reportDescription")}
      />
      {!properties.length ? (
        <Alert tone="info">{t("noLocations")}</Alert>
      ) : (
        <JobForm
          orgSlug={ws.organisation.slug}
          orgId={ws.organisation.id}
          userId={ws.user.id}
          kind={kind}
          locations={properties.map(({ id, name }) => ({ id, name }))}
          assets={assets ?? []}
          defaultLocationId={defaultLocationId}
          defaultAssetId={asset?.id ?? null}
          defaultTitle={prefillTitle.length >= 3 ? prefillTitle : undefined}
          defaultDetails={prefillDetails || undefined}
          source={source}
          canSetDue={manager}
        />
      )}
    </div>
  );
}
