import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { SectionHeading } from "@/components/ui/section-heading";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { formatLongDate, londonToday } from "@/core/time";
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
}: PageProps<"/app/[orgSlug]/spa/packages">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  requirePermission(ws, "spa.manage");
  const t = await getTranslations("spa.packages");
  const ts = await getTranslations("spa");
  const slug = ws.organisation.slug;
  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
        <EmptyState icon={Sparkles} title={ts("noProperty")} />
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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <SpaTabs ws={ws} />
      {setup.failed || booking.failed ? <Alert tone="danger">{ts("loadFailed")}</Alert> : null}

      <section aria-labelledby="spa-packages" className="flex flex-col gap-3">
        <SectionHeading
          id="spa-packages"
          title={t("listTitle")}
          count={booking.packages.filter((p) => !p.archived_at).length}
        />
        {booking.packages.length ? null : (
          <p className="text-muted-foreground text-sm">{t("empty")}</p>
        )}
        {booking.packages.map((p) => (
          <Card key={p.id}>
            <CardHeader>
              <CardTitle>{p.name}</CardTitle>
              <CardDescription>
                {[
                  formatPence(p.price_pence),
                  p.items.map((id) => names.get(id) ?? "—").join(", "),
                  p.archived_at ? t("archived") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <PackageForm orgSlug={slug} locationId={current.id} pkg={p} treatments={treatments} />
            </CardContent>
          </Card>
        ))}
        {treatments.length ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("addTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <PackageForm
                orgSlug={slug}
                locationId={current.id}
                pkg={null}
                treatments={treatments}
              />
            </CardContent>
          </Card>
        ) : (
          <p className="text-muted-foreground text-sm">{t("treatmentFirst")}</p>
        )}
      </section>
    </div>
  );
}
