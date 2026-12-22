import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { SectionHeading } from "@/components/ui/section-heading";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { TreatmentExtrasForm } from "@/modules/spa/components/booking-setup-forms";
import { TherapistLinksForm, TreatmentForm } from "@/modules/spa/components/forms";
import { loadBookingSetup, loadMembers, loadSetupLists, loadTherapists } from "@/modules/spa/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.treatments");
  return { title: t("title") };
}

/** Treatments at the current property and who does them (spa managers). */
export default async function SpaTreatmentsPage({
  params,
}: PageProps<"/app/[orgSlug]/spa/treatments">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  requirePermission(ws, "spa.manage");
  const t = await getTranslations("spa.treatments");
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
  const [setup, booking, staff, members] = await Promise.all([
    loadSetupLists(ws, supabase, current.id),
    loadBookingSetup(ws, supabase, current.id, londonToday()),
    loadTherapists(ws, supabase),
    loadMembers(ws, supabase),
  ]);
  const inUse = setup.treatments.filter((tr) => !tr.archived_at);
  const linksOf = (membershipId: string) =>
    new Set(staff.links.filter((l) => l.membership_id === membershipId).map((l) => l.treatment_id));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <SpaTabs ws={ws} />
      {setup.failed || booking.failed || staff.failed ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : null}

      <section aria-labelledby="spa-treatments" className="flex flex-col gap-3">
        <SectionHeading id="spa-treatments" title={t("listTitle")} count={inUse.length} />
        {setup.treatments.map((tr) => (
          <Card key={tr.id}>
            <CardHeader>
              <CardTitle>{tr.name}</CardTitle>
              <CardDescription>
                {[
                  t("minutesShort", { count: tr.minutes }),
                  tr.needs_consultation ? t("consultationYes") : null,
                  tr.external_code ? t("codeShort", { code: tr.external_code }) : null,
                  tr.archived_at ? t("archived") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <details>
                <summary className="text-accent-text min-h-11 cursor-pointer content-center text-sm font-semibold">
                  {t("change")}
                </summary>
                <div className="flex flex-col gap-6 pt-3">
                  <TreatmentForm orgSlug={slug} locationId={current.id} treatment={tr} />
                  <div className="border-border flex flex-col gap-3 border-t pt-4">
                    <h3 className="text-sm font-semibold">{t("extrasTitle")}</h3>
                    {/* A form drawn from lists that did not load would save them as empty. */}
                    {booking.failed ? (
                      <Alert tone="danger">{ts("loadFailed")}</Alert>
                    ) : (
                      <TreatmentExtrasForm
                        orgSlug={slug}
                        treatment={tr}
                        equipment={booking.equipment.filter((e) => !e.archived_at)}
                        links={booking.links}
                      />
                    )}
                  </div>
                </div>
              </details>
            </CardContent>
          </Card>
        ))}
        <Card>
          <CardHeader>
            <CardTitle>{t("addTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <TreatmentForm orgSlug={slug} locationId={current.id} treatment={null} />
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="spa-therapists" className="flex flex-col gap-3">
        <SectionHeading
          id="spa-therapists"
          title={t("therapistsTitle")}
          description={t("therapistsBody")}
          count={staff.therapists.length}
        />
        {staff.failed || setup.failed ? (
          <Alert tone="danger">{ts("loadFailed")}</Alert>
        ) : inUse.length ? (
          <Card>
            <CardContent className="flex flex-col gap-6 pt-6">
              {members.map((p) => (
                <TherapistLinksForm
                  key={p.id}
                  orgSlug={slug}
                  person={p}
                  treatments={inUse}
                  linked={linksOf(p.id)}
                />
              ))}
            </CardContent>
          </Card>
        ) : (
          <p className="text-muted-foreground text-sm">{t("treatmentFirst")}</p>
        )}
      </section>
    </div>
  );
}
