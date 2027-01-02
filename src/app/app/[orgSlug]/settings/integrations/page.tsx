import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ConnectionsSection } from "@/components/integrations/connections-section";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { EmptyState } from "@/components/ui/feedback";
import { ListRows } from "@/components/ui/list-row";
import { AccountsConnections } from "@/modules/finance/components/accounts-connections";
import { HrConnectionsLink } from "@/modules/hr/partners/components/hr-connections-link";
import { ACCOUNTS_PROVIDERS } from "@/core/integrations/accounts/provider";
import { getIntegrationOverview } from "@/core/integrations/queries";
import { can, getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { listMyProperties } from "@/core/properties";
import { ConnectionCard } from "@/modules/pms/components/connection-card";
import { getConnections, getRoomsDates } from "@/modules/pms/queries";
import { SettingsTop } from "../_parts/settings-top";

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
  const live = pmsConnections.filter((c) => c.mode === "live").map((c) => c.location_id);
  const roomsDates = new Map(
    await Promise.all(live.map(async (id) => [id, await getRoomsDates(id)] as const)),
  );
  const slug = ws.organisation.slug;
  const canSetPassword = twoStepOk(ws);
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
      <SettingsTop ws={ws} title={t("title")} />
      {showPms ? (
        <ListRows
          title={t("sectionTitle")}
          count={properties.length}
          description={t("pageHint")}
          tone="peach"
        >
          {properties.length === 0 ? (
            <EmptyState title={t("noProperties")} />
          ) : (
            properties.map((p) => (
              <ConnectionCard
                key={p.id}
                orgSlug={slug}
                property={{ id: p.id, name: p.name }}
                connection={byLocation.get(p.id) ?? null}
                roomsDates={roomsDates.get(p.id) ?? []}
                canSetPassword={canSetPassword}
                mfa={mfa}
              />
            ))
          )}
        </ListRows>
      ) : null}
      <HrConnectionsLink ws={ws} />
      <AccountsConnections
        ws={ws}
        mfa={connectionsMfa}
        connected={(overview?.connections ?? []).some((c) =>
          (ACCOUNTS_PROVIDERS as readonly string[]).includes(c.provider),
        )}
      />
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
