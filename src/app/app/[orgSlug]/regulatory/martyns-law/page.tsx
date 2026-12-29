import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionRow, BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { assertLoaded } from "@/lib/supabase/loaded";
import {
  DRILL_MONTHS,
  PROCEDURES,
  awareness,
  drillDue,
  tierFor,
  type DrillMonths,
} from "@/modules/regulatory/martyns-law";
import {
  MlawNoticeForm,
  MlawPackForm,
  MlawSiteForm,
} from "@/modules/regulatory/components/martyns-law-forms";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("regulatory.martynsLaw");
  return { title: t("title") };
}

/**
 * Martyn's Law readiness (standard duty only): expected capacity, the four procedures as SOPs
 * staff confirm they have read, drills as checklists, and the business's own log of SIA
 * notifications. A guide, not legal advice; it never says a site meets the law.
 */
export default async function MartynsLawPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/regulatory/martyns-law">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "regulatory_intelligence");
  if (!can(ws, "regulatory.protect")) notFound();
  const t = await getTranslations("regulatory.martynsLaw");
  const slug = ws.organisation.slug;
  const appBase = `/app/${slug}`;
  const supabase = await createClient();

  const [{ data: rows, error }, { current }] = await Promise.all([
    supabase.rpc("mlaw_readiness", { p_org: ws.organisation.id }),
    getCurrentProperty(ws),
  ]);

  const sites = new Map<string, string>();
  for (const r of rows ?? []) sites.set(r.location_id, r.location_name);
  const wanted = typeof sp.site === "string" ? sp.site : current?.id;
  const siteId = wanted && sites.has(wanted) ? wanted : [...sites.keys()][0];
  const siteRows = (rows ?? []).filter((r) => r.location_id === siteId);
  const site = siteRows[0];
  const today = londonToday();

  const spaces =
    site && ws.enabledModules.has("events")
      ? await supabase
          .from("ev_spaces")
          .select("capacity_seated, capacity_standing")
          .eq("organisation_id", ws.organisation.id)
          .eq("location_id", site.location_id)
          .is("archived_at", null)
      : null;
  assertLoaded(spaces);
  const spaceTotal = (spaces?.data ?? []).reduce(
    (sum, s) => sum + Math.max(s.capacity_seated ?? 0, s.capacity_standing ?? 0),
    0,
  );

  const months = (
    DRILL_MONTHS.includes(site?.drill_every_months as DrillMonths) ? site!.drill_every_months : 6
  ) as DrillMonths;
  const packCreated = site?.pack_created_at ? londonToday(new Date(site.pack_created_at)) : null;
  const tier = tierFor(site?.expected_capacity ?? null);
  const canCreatePack =
    can(ws, "sops.edit") &&
    can(ws, "checklists.manage") &&
    ws.enabledModules.has("sop_library") &&
    ws.enabledModules.has("daily_operations");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `${appBase}/regulatory?tab=licences`, label: t("back") }}
        title={t("title")}
        description={t("description")}
      />
      <Alert tone="warning" title={t("notInForce")} live={false}>
        {t("guide")}
      </Alert>

      {error ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : !site ? (
        <Alert tone="info">{t("noSites")}</Alert>
      ) : (
        <>
          {sites.size > 1 ? (
            <LinkTabs
              label={t("sites")}
              tabs={[...sites].map(([id, name]) => ({
                href: `${appBase}/regulatory/martyns-law?site=${id}`,
                label: name,
                active: id === siteId,
              }))}
            />
          ) : null}

          <TintBox
            heading="h2"
            tone="peach"
            title={t("site.title", { site: site.location_name })}
            description={t(`tier.${tier}`)}
          >
            <BoxBody>
              {spaceTotal > 0 ? (
                <p className="text-muted-foreground text-sm">
                  {t("site.spacesHint", { count: spaceTotal })}
                </p>
              ) : null}
              <MlawSiteForm
                orgSlug={slug}
                locationId={site.location_id}
                capacity={site.expected_capacity}
                note={site.capacity_note}
                drillMonths={months}
              />
            </BoxBody>
          </TintBox>

          <TintBox
            heading="h2"
            tone="mauve"
            title={t("pack.title")}
            description={t("pack.description")}
          >
            {site.procedure === null ? (
              <BoxBody>
                {canCreatePack ? (
                  <>
                    <p>{t("pack.explain")}</p>
                    <MlawPackForm orgSlug={slug} locationId={site.location_id} />
                  </>
                ) : (
                  <Alert tone="info" live={false}>
                    {t("pack.needPermissions")}
                  </Alert>
                )}
              </BoxBody>
            ) : (
              <ul className="divide-border border-border divide-y border-t">
                {siteRows
                  .filter((r) => r.procedure !== null)
                  .sort((a, b) => a.procedure! - b.procedure!)
                  .map((r) => {
                    const name = PROCEDURES[r.procedure!];
                    const a = awareness(r.aware ?? 0, r.staff ?? 0);
                    const due = drillDue(r.last_drill_on, packCreated, months, today);
                    return (
                      <li key={name}>
                        <ActionRow
                          title={t(`procedures.${name}`)}
                          meta={
                            <>
                              {r.sop_published
                                ? t("pack.aware", { aware: a.aware, staff: a.staff })
                                : t("pack.publishFirst")}
                              {" · "}
                              {r.last_drill_on
                                ? t("pack.lastDrill", { date: formatDate(r.last_drill_on) })
                                : t("pack.noDrill")}
                              {due.dueOn ? (
                                <span
                                  className={due.overdue ? "font-bold text-(--danger-text)" : ""}
                                >
                                  {" · "}
                                  {due.overdue
                                    ? t("pack.drillOverdue", { date: formatDate(due.dueOn) })
                                    : t("pack.drillDue", { date: formatDate(due.dueOn) })}
                                </span>
                              ) : null}
                            </>
                          }
                          word={r.sop_published ? t("pack.published") : t("pack.draft")}
                        >
                          <div className="flex flex-wrap gap-2">
                            {r.sop_id ? (
                              <Button asChild variant="secondary">
                                <Link href={`${appBase}/sops/${r.sop_id}`}>
                                  {t("pack.openProcedure")}
                                </Link>
                              </Button>
                            ) : null}
                            <Button asChild variant="secondary">
                              <Link href={`${appBase}/checklists`}>{t("pack.runDrill")}</Link>
                            </Button>
                          </div>
                        </ActionRow>
                      </li>
                    );
                  })}
              </ul>
            )}
          </TintBox>

          <TintBox
            heading="h2"
            tone="cream"
            title={t("sia.title")}
            description={t("sia.description")}
          >
            <BoxBody>
              <p className="text-sm">
                {site.last_notice_on && site.last_notice_reason
                  ? t("sia.last", {
                      date: formatDate(site.last_notice_on),
                      reason: t(`sia.reasons.${site.last_notice_reason}`),
                    })
                  : t("sia.none")}
              </p>
              <MlawNoticeForm orgSlug={slug} locationId={site.location_id} today={today} />
            </BoxBody>
          </TintBox>
        </>
      )}

      <p className="text-muted-foreground text-xs">{t("footer")}</p>
    </div>
  );
}
