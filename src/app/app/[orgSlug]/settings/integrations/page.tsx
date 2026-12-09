import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ConnectionsSection } from "@/components/integrations/connections-section";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getIntegrationOverview } from "@/core/integrations/queries";
import { can, getWorkspace } from "@/core/tenancy";
import { listMyProperties } from "@/core/properties";
import { ConnectionCard } from "@/modules/pms/components/connection-card";
import { getConnections } from "@/modules/pms/queries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("integrations") };
}

/**
 * Settings → Integrations: the hotel system (Hotel PMS) connection for each property, when
 * the module is on and the person holds pms.manage (unchanged), and the integration
 * framework's connections, for integrations.manage holders.
 */
export default async function IntegrationsPage({
  params,
}: PageProps<"/app/[orgSlug]/settings/integrations">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const showPms = ws.enabledModules.has("pms") && can(ws, "pms.manage");
  const showConnections = can(ws, "integrations.manage");
  if (!showPms && !showConnections) notFound();
  const [t, tc, properties, pmsConnections, overview] = await Promise.all([
    getTranslations("pms"),
    getTranslations("integrationSettings.connections.credential"),
    listMyProperties(ws),
    showPms ? getConnections(ws.organisation.id) : Promise.resolve([]),
    showConnections ? getIntegrationOverview(ws.organisation.id) : Promise.resolve(null),
  ]);
  const byLocation = new Map(pmsConnections.map((c) => [c.location_id, c]));
  const slug = ws.organisation.slug;
  const canSetPassword = ws.user.aal === "aal2";
  const next = `/app/${slug}/settings/integrations`;
  // The shared two-step prompt, shown in the password's place until this session has passed it.
  const mfa = canSetPassword ? null : (
    <MfaRequired
      next={next}
      title={t("form.mfaTitle")}
      hints={{ verify: t("form.mfaVerifyHint"), setup: t("form.mfaSetupHint") }}
    />
  );
  const connectionsMfa = canSetPassword ? null : (
    <MfaRequired
      next={next}
      title={tc("mfaTitle")}
      hints={{ verify: tc("mfaVerifyHint"), setup: tc("mfaSetupHint") }}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      {showPms ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t("sectionTitle")}</CardTitle>
              <CardDescription>{t("pageHint")}</CardDescription>
            </CardHeader>
          </Card>
          {properties.length === 0 ? (
            <p className="text-muted-foreground">{t("noProperties")}</p>
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {properties.map((p) => (
                <li key={p.id} className="min-w-0">
                  <ConnectionCard
                    orgSlug={slug}
                    property={{ id: p.id, name: p.name }}
                    connection={byLocation.get(p.id) ?? null}
                    canSetPassword={canSetPassword}
                    mfa={mfa}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
      {overview ? (
        <ConnectionsSection
          orgSlug={slug}
          overview={overview}
          places={properties.map((p) => ({ id: p.id, name: p.name }))}
          canUseMfa={canSetPassword}
          mfa={connectionsMfa}
        />
      ) : null}
    </div>
  );
}
