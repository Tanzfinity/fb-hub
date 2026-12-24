import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRows } from "@/components/ui/list-row";
import { BoxBody, OpenRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { PackageForm } from "@/modules/spa/components/booking-setup-forms";
import { loadBookingSetup, loadSetupLists } from "@/modules/spa/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.packages");
  return { title: t("title") };
}

/** Spa packages at the current property (spa managers): spa days and bundles at one price. */
export default async function SpaPackagesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/spa/packages">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  requirePermission(ws, "spa.manage");
  const t = await getTranslations("spa.packages");
  const ts = await getTranslations("spa");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <EmptyState title={ts("noProperty")} />
      </div>
    );
  }
  const supabase = await createClient();
  const [setup, booking] = await Promise.all([
    loadSetupLists(ws, supabase, current.id),
    loadBookingSetup(ws, supabase, current.id, londonToday()),
  ]);
  const treatments = setup.treatments.filter((tr) => !tr.archived_at);
  const names = new Map(setup.treatments.map((tr) => [tr.id, tr.name]));

  const base = `/app/${slug}/spa/packages`;
  const adding = treatments.length > 0 && sp.new === "1";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          treatments.length && !adding ? (
            <Button asChild>
              <Link href={`${base}?new=1`}>{t("addTitle")}</Link>
            </Button>
          ) : undefined
        }
      />
      <SpaTabs ws={ws} />
      {setup.failed || booking.failed ? <Alert tone="danger">{ts("loadFailed")}</Alert> : null}

      {adding ? (
        <TintBox heading="h2" tone="mauve" title={t("addTitle")}>
          <BoxBody>
            <PackageForm
              orgSlug={slug}
              locationId={current.id}
              pkg={null}
              treatments={treatments}
            />
            <Button asChild variant="secondary" className="self-start">
              <Link href={base}>{tc("cancel")}</Link>
            </Button>
          </BoxBody>
        </TintBox>
      ) : null}

      <ListRows
        title={t("listTitle")}
        count={booking.packages.filter((p) => !p.archived_at).length}
      >
        {booking.packages.length ? (
          booking.packages.map((p) => (
            <OpenRow
              key={p.id}
              title={p.name}
              meta={p.items.map((id) => names.get(id) ?? "—").join(", ")}
              word={p.archived_at ? t("archived") : formatPence(p.price_pence)}
            >
              <PackageForm orgSlug={slug} locationId={current.id} pkg={p} treatments={treatments} />
            </OpenRow>
          ))
        ) : (
          <EmptyState title={treatments.length ? t("empty") : t("treatmentFirst")} />
        )}
      </ListRows>
    </div>
  );
}
