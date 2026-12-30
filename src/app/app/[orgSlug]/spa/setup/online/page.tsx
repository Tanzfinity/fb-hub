import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NotPublicNote, closedToPublic } from "@/components/app-shell/demo-note";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { siteOrigin } from "@/lib/site-origin";
import { createClient } from "@/lib/supabase/server";
import { SpaSetupTabs } from "@/modules/spa/components/setup-tabs";
import { loadBookingSetup, loadSetupLists, loadTherapists } from "@/modules/spa/data";
import {
  OnlineBlockers,
  OnlineCodes,
  OnlineSettingsForm,
  OnlineSitesForm,
} from "@/modules/spa/online/components/online-settings";
import { onlineBlockers } from "@/modules/spa/online/embed";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.online");
  return { title: t("title") };
}

/** Online booking for the current property: the rules, the business's websites and the codes to paste. */
export default async function SpaOnlinePage({
  params,
}: PageProps<"/app/[orgSlug]/spa/setup/online">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  requirePermission(ws, "spa.manage");
  const t = await getTranslations("spa.online");
  const ts = await getTranslations("spa");
  const slug = ws.organisation.slug;
  const org = ws.organisation.id;
  const { current } = await getCurrentProperty(ws);
  const back = { href: `/app/${slug}/spa/setup`, label: ts("setup.title") };
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} back={back} />
        <EmptyState title={ts("noProperty")} />
      </div>
    );
  }
  const supabase = await createClient();
  const [setup, booking, sites, staff, base] = await Promise.all([
    loadSetupLists(ws, supabase, current.id),
    loadBookingSetup(ws, supabase, current.id, londonToday()),
    supabase
      .from("spa_online_sites")
      .select("origin")
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .order("origin"),
    loadTherapists(ws, supabase),
    siteOrigin(),
  ]);
  const shifts = await supabase
    .from("shifts")
    .select("id")
    .eq("organisation_id", org)
    .eq("location_id", current.id)
    .eq("status", "published")
    .in(
      "membership_id",
      staff.therapists.map((p) => p.id),
    )
    .gt("starts_at", new Date().toISOString())
    .limit(1);
  const failed =
    setup.failed || booking.failed || staff.failed || Boolean(sites.error || shifts.error);
  const s = setup.settings;
  const blockers = failed
    ? []
    : onlineBlockers({
        department: Boolean(s?.department_id),
        hours: booking.hours.length,
        shifts: shifts.data?.length ?? 0,
        treatments: setup.treatments,
        packages: booking.packages,
      });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} back={back} />
      <SpaTabs ws={ws} />
      <SpaSetupTabs orgSlug={slug} open="online" />
      {failed ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : (
        <>
          <NotPublicNote ws={ws} />
          <Alert tone={s?.online_enabled && !closedToPublic(ws) ? "success" : "info"} live={false}>
            {t(s?.online_enabled ? "isOn" : "isOff")}
          </Alert>
          {blockers.length ? (
            <Alert tone="warning" title={t("blockersTitle")} live={false}>
              <OnlineBlockers blockers={blockers} />
            </Alert>
          ) : null}
          <TintBox heading="h2" tone="peach" title={t("rulesTitle")} description={t("rulesBody")}>
            <BoxBody>
              <OnlineSettingsForm orgSlug={slug} locationId={current.id} settings={s} />
            </BoxBody>
          </TintBox>
          <TintBox heading="h2" tone="mauve" title={t("sitesTitle")} description={t("sitesBody")}>
            <BoxBody>
              <OnlineSitesForm
                orgSlug={slug}
                locationId={current.id}
                sites={(sites.data ?? []).map((r) => r.origin)}
              />
            </BoxBody>
            <BoxBody>
              <h3 className="font-bold">{t("codesTitle")}</h3>
              <p className="text-muted-foreground text-sm">{t("codesBody")}</p>
              {s?.online_slug ? (
                <>
                  {s.online_enabled && !closedToPublic(ws) ? (
                    <Button asChild variant="secondary" className="self-start">
                      <a href={`/book/${s.online_slug}`} target="_blank" rel="noopener">
                        {t("preview")}
                        <span className="sr-only"> ({t("newTab")})</span>
                      </a>
                    </Button>
                  ) : null}
                  <OnlineCodes
                    base={base}
                    slug={s.online_slug}
                    title={t("frameTitle", { spa: current.name })}
                  />
                </>
              ) : (
                <p className="text-muted-foreground text-sm">{t("slugFirst")}</p>
              )}
            </BoxBody>
          </TintBox>
        </>
      )}
    </div>
  );
}
