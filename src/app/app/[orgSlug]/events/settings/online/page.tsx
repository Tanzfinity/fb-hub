import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NotPublicNote, closedToPublic } from "@/components/app-shell/demo-note";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { departmentCover } from "@/core/department-kind";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { siteOrigin } from "@/lib/site-origin";
import { createClient } from "@/lib/supabase/server";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import {
  OnlineCodes,
  OnlineSettingsForm,
  OnlineSitesForm,
} from "@/modules/events/online/components/online-settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.online");
  return { title: t("title") };
}

/** Online enquiries for the current property: the form, the business's websites and the codes to paste. */
export default async function EventsOnlinePage({
  params,
}: PageProps<"/app/[orgSlug]/events/settings/online">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.manage");
  const [t, te] = await Promise.all([getTranslations("events.online"), getTranslations("events")]);
  const slug = ws.organisation.slug;
  const settingsHref = `/app/${slug}/events/settings`;
  const back = { href: settingsHref, label: te("settings.title") };
  const [{ current }, cover] = await Promise.all([getCurrentProperty(ws), departmentCover(ws)]);
  if (eventsWorkspace(ws, cover, current?.id ?? null).limited)
    return <EventsLimitPage title={t("title")} back={settingsHref} failed={cover.failed} />;
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} back={back} />
        <EmptyState title={te("chooseProperty")} />
      </div>
    );
  }
  const supabase = await createClient();
  const [settings, sites, base] = await Promise.all([
    supabase
      .from("ev_online_settings")
      .select(
        "enabled, slug, phone, privacy_url, intro, accent, theme, daily_limit, retention_months",
      )
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", current.id)
      .maybeSingle(),
    supabase
      .from("ev_online_sites")
      .select("origin")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", current.id)
      .order("origin"),
    siteOrigin(),
  ]);
  const s = settings.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} back={back} />
      <EventsTabs ws={ws} />
      {settings.error || sites.error ? (
        <Alert tone="danger">{te("loadError")}</Alert>
      ) : (
        <>
          <NotPublicNote ws={ws} />
          <Alert tone={s?.enabled && !closedToPublic(ws) ? "success" : "info"} live={false}>
            {t(s?.enabled ? "isOn" : "isOff", { property: current.name })}
          </Alert>
          <TintBox heading="h2" tone="peach" title={t("formTitle")} description={t("formBody")}>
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
              {s?.slug ? (
                <>
                  {s.enabled && !closedToPublic(ws) ? (
                    <Button asChild variant="secondary" className="self-start">
                      <a href={`/enquire/${s.slug}`} target="_blank" rel="noopener">
                        {t("preview")}
                        <span className="sr-only"> ({t("newTab")})</span>
                      </a>
                    </Button>
                  ) : null}
                  <OnlineCodes
                    base={base}
                    slug={s.slug}
                    title={t("frameTitle", { property: current.name })}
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
