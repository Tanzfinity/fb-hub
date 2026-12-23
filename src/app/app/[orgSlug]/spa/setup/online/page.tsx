import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ExternalLink, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { siteOrigin } from "@/lib/site-origin";
import { createClient } from "@/lib/supabase/server";
import { loadBookingSetup, loadSetupLists, loadTherapists } from "@/modules/spa/data";
import {
  OnlineBlockers,
  OnlineCodes,
  OnlineSettingsForm,
  OnlineSitesForm,
} from "@/modules/spa/online/components/online-settings";
import { PaySettings } from "@/modules/spa/online/components/pay-settings";
import { onlineBlockers } from "@/modules/spa/online/embed";
import { stripeState } from "@/modules/spa/online/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.online");
  return { title: t("title") };
}

/** Online booking for the current property: the rules, the business's websites and the codes to paste. */
export default async function SpaOnlinePage({
  params,
  searchParams,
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
        <EmptyState icon={Sparkles} title={ts("noProperty")} />
      </div>
    );
  }
  const supabase = await createClient();
  const [setup, booking, sites, account, staff, base, { stripe }] = await Promise.all([
    loadSetupLists(ws, supabase, current.id),
    loadBookingSetup(ws, supabase, current.id, londonToday()),
    supabase
      .from("spa_online_sites")
      .select("origin")
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .order("origin"),
    supabase
      .from("spa_pay_accounts")
      .select("charges_enabled")
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .maybeSingle(),
    loadTherapists(ws, supabase),
    siteOrigin(),
    searchParams,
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
    setup.failed ||
    booking.failed ||
    staff.failed ||
    Boolean(sites.error || account.error || shifts.error);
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
      <PageHeader
        kicker={current.name}
        title={t("title")}
        description={t("description")}
        back={back}
      />
      <SpaTabs ws={ws} />
      {failed ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : (
        <>
          <Alert tone={s?.online_enabled ? "success" : "info"} live={false}>
            {t(s?.online_enabled ? "isOn" : "isOff")}
          </Alert>
          {blockers.length ? (
            <Alert tone="warning" title={t("blockersTitle")} live={false}>
              <OnlineBlockers blockers={blockers} />
            </Alert>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>{t("rulesTitle")}</CardTitle>
              <CardDescription>{t("rulesBody")}</CardDescription>
            </CardHeader>
            <CardContent>
              <OnlineSettingsForm orgSlug={slug} locationId={current.id} settings={s} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("pay.title")}</CardTitle>
              <CardDescription>{t("pay.body")}</CardDescription>
            </CardHeader>
            <CardContent>
              <PaySettings
                orgSlug={slug}
                locationId={current.id}
                settings={s}
                state={stripeState(account.data)}
                expired={stripe === "again"}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("sitesTitle")}</CardTitle>
              <CardDescription>{t("sitesBody")}</CardDescription>
            </CardHeader>
            <CardContent>
              <OnlineSitesForm
                orgSlug={slug}
                locationId={current.id}
                sites={(sites.data ?? []).map((r) => r.origin)}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("codesTitle")}</CardTitle>
              <CardDescription>{t("codesBody")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              {s?.online_slug ? (
                <>
                  {s.online_enabled ? (
                    <Button asChild variant="secondary" className="self-start">
                      <a href={`/book/${s.online_slug}`} target="_blank" rel="noopener">
                        <ExternalLink aria-hidden />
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
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
