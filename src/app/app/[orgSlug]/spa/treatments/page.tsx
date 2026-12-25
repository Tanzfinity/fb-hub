import type { Metadata } from "next";
import { OtherPropertyLine } from "@/components/other-property-line";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRows } from "@/components/ui/list-row";
import { BoxBody, OpenRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { TreatmentExtrasForm } from "@/modules/spa/components/booking-setup-forms";
import { TreatmentForm } from "@/modules/spa/components/forms";
import { WhoDoesWhat } from "@/modules/spa/components/who-does-what";
import { loadBookingSetup, loadMembers, loadSetupLists, loadTherapists } from "@/modules/spa/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.treatments");
  return { title: t("title") };
}

/** Treatments at the current property and who does them (spa managers). */
export default async function SpaTreatmentsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/spa/treatments">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  requirePermission(ws, "spa.manage");
  const t = await getTranslations("spa.treatments");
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
  const [setup, booking, staff, members] = await Promise.all([
    loadSetupLists(ws, supabase, current.id),
    loadBookingSetup(ws, supabase, current.id, londonToday()),
    loadTherapists(ws, supabase),
    loadMembers(ws, supabase),
  ]);
  const inUse = setup.treatments.filter((tr) => !tr.archived_at);
  const base = `/app/${slug}/spa/treatments`;
  const who = sp.tab === "who";
  const adding = !who && sp.new === "1";
  const linksOf = (membershipId: string) =>
    staff.links.filter((l) => l.membership_id === membershipId).map((l) => l.treatment_id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          who || adding ? undefined : (
            <Button asChild>
              <Link href={`${base}?new=1`}>{t("addTitle")}</Link>
            </Button>
          )
        }
      />
      <SpaTabs ws={ws} />
      {!setup.failed && setup.treatments.length === 0 ? (
        <OtherPropertyLine ws={ws} what="treatments" />
      ) : null}
      {setup.failed || booking.failed || staff.failed ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : null}
      <LinkTabs
        label={t("title")}
        tabs={[
          { href: base, label: t("listTitle"), active: !who },
          { href: `${base}?tab=who`, label: t("therapistsTitle"), active: who },
        ]}
      />

      {adding ? (
        <TintBox heading="h2" tone="mauve" title={t("addTitle")}>
          <BoxBody>
            <TreatmentForm orgSlug={slug} locationId={current.id} treatment={null} />
            <Button asChild variant="secondary" className="self-start">
              <Link href={base}>{tc("cancel")}</Link>
            </Button>
          </BoxBody>
        </TintBox>
      ) : null}

      {who ? (
        // Drawn from lists that did not load, it would save people's treatments as none.
        staff.failed || setup.failed ? null : (
          <TintBox
            heading="h2"
            tone="peach"
            title={t("therapistsTitle")}
            description={t("therapistsBody")}
            count={staff.therapists.length}
          >
            {inUse.length ? (
              <WhoDoesWhat
                key={current.id}
                orgSlug={slug}
                locationId={current.id}
                treatments={inUse.map((tr) => ({ id: tr.id, name: tr.name }))}
                people={members.map((p) => ({ ...p, linked: linksOf(p.id) }))}
              />
            ) : (
              <BoxBody>{t("treatmentFirst")}</BoxBody>
            )}
          </TintBox>
        )
      ) : (
        <ListRows title={t("listTitle")} count={inUse.length}>
          {setup.treatments.length ? (
            setup.treatments.map((tr) => (
              <OpenRow
                key={tr.id}
                title={tr.name}
                meta={[
                  tr.needs_consultation ? t("consultationYes") : null,
                  tr.external_code ? t("codeShort", { code: tr.external_code }) : null,
                  tr.archived_at ? t("archived") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                word={t("minutesShort", { count: tr.minutes })}
              >
                <div className="flex flex-col gap-6">
                  <TreatmentForm orgSlug={slug} locationId={current.id} treatment={tr} />
                  <div className="border-border flex flex-col gap-3 border-t pt-4">
                    <h3 className="font-bold">{t("extrasTitle")}</h3>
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
              </OpenRow>
            ))
          ) : (
            <EmptyState title={t("treatmentFirst")} />
          )}
        </ListRows>
      )}
    </div>
  );
}
