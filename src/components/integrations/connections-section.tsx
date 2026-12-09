import { getTranslations } from "next-intl/server";
import { Plug } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { requestIntegrationSync, setIntegrationStatus } from "@/core/integrations/actions";
import { integrationRegistry } from "@/core/integrations";
import {
  connectionLabel,
  LABEL_TONE,
  providerAvailable,
  providerBadges,
  type ProviderInfo,
} from "@/core/integrations/labels";
import type { IntegrationConnection, IntegrationOverview } from "@/core/integrations/queries";
import { formatDateTime } from "@/core/time";
import {
  ConnectionSettingsForm,
  CredentialForm,
  DeleteConnectionControl,
} from "./connection-forms";

type Translate = Awaited<ReturnType<typeof getTranslations<"integrationSettings.connections">>>;

/**
 * Settings → Integrations → Connections: every provider the platform knows, labelled
 * honestly, and the business's connections to it. A mock is always labelled as a mock and a
 * switched-on mock as "On (test data only)"; nothing here calls a mock live.
 */
export async function ConnectionsSection({
  orgSlug,
  overview,
  places,
  canUseMfa,
  mfa,
}: {
  orgSlug: string;
  overview: IntegrationOverview;
  /** The properties this person can reach. */
  places: { id: string; name: string }[];
  canUseMfa: boolean;
  mfa: React.ReactNode;
}) {
  const t = await getTranslations("integrationSettings.connections");
  const platformOn = overview.providers.some((p) => p.platformOn);

  return (
    <section aria-labelledby="integration-connections" className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle id="integration-connections">{t("title")}</CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>
        {platformOn ? null : (
          <CardContent>
            <Alert tone="info" live={false}>
              {t("platformOff")}
            </Alert>
          </CardContent>
        )}
      </Card>
      <ul className="grid gap-4 lg:grid-cols-2">
        {overview.providers.map((p) => (
          <li key={p.provider} className="min-w-0">
            <ProviderCard
              t={t}
              orgSlug={orgSlug}
              provider={p}
              connections={overview.connections.filter((c) => c.provider === p.provider)}
              places={places}
              canUseMfa={canUseMfa}
              mfa={mfa}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProviderCard({
  t,
  orgSlug,
  provider,
  connections,
  places,
  canUseMfa,
  mfa,
}: {
  t: Translate;
  orgSlug: string;
  provider: ProviderInfo;
  connections: IntegrationConnection[];
  places: { id: string; name: string }[];
  canUseMfa: boolean;
  mfa: React.ReactNode;
}) {
  // A provider added by a later migration without a message yet shows by its key (review M7).
  const name = t.has(`providers.${provider.provider}`)
    ? t(`providers.${provider.provider}`)
    : provider.provider;
  const kindName = t.has(`kinds.${provider.kind}`) ? t(`kinds.${provider.kind}`) : provider.kind;
  const known = integrationRegistry.get(provider.provider);
  // A new connection only for an available mock: no real provider can be set up here yet.
  const canAdd = providerAvailable(provider) && provider.isMock && known !== undefined;
  const placeName = (id: string | null) =>
    id === null
      ? t("scopeBusiness")
      : (places.find((p) => p.id === id)?.name ?? t("scopeProperty"));

  return (
    <Card>
      <CardHeader className="flex-row items-start gap-4">
        <span className="bg-surface-muted flex size-11 shrink-0 items-center justify-center rounded-full">
          <Plug className="size-5" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <CardTitle className="break-words">{name}</CardTitle>
          <p className="text-muted-foreground text-sm">{kindName}</p>
          <div className="flex flex-wrap gap-2">
            {providerBadges(provider).map((b) => (
              <Badge key={b} tone={LABEL_TONE[b]}>
                {t(`badges.${b}`)}
              </Badge>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {provider.isMock ? <p className="text-muted-foreground text-sm">{t("mockNote")}</p> : null}
        {provider.provider === "rezlynx" ? (
          <p className="text-muted-foreground text-sm">{t("rezlynxNote")}</p>
        ) : null}
        {connections.length > 0 ? (
          <ul className="flex flex-col gap-4">
            {connections.map((c) => (
              <li key={c.id} className="border-border flex flex-col gap-4 border-t pt-4">
                <ConnectionItem
                  t={t}
                  orgSlug={orgSlug}
                  provider={provider}
                  providerName={name}
                  connection={c}
                  where={placeName(c.location_id)}
                  requiresCredential={known?.requiresCredential ?? false}
                  places={places}
                  canUseMfa={canUseMfa}
                  mfa={mfa}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">{t("noConnections")}</p>
        )}
        {canAdd ? (
          <ConnectionSettingsForm
            orgSlug={orgSlug}
            provider={provider.provider}
            providerName={name}
            places={places}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}

function ConnectionItem({
  t,
  orgSlug,
  provider,
  providerName,
  connection,
  where,
  requiresCredential,
  places,
  canUseMfa,
  mfa,
}: {
  t: Translate;
  orgSlug: string;
  provider: ProviderInfo;
  providerName: string;
  connection: IntegrationConnection;
  where: string;
  requiresCredential: boolean;
  places: { id: string; name: string }[];
  canUseMfa: boolean;
  mfa: React.ReactNode;
}) {
  const label = connectionLabel({
    status: connection.status,
    provider,
    requiresCredential,
    hasCredential: connection.hasCredential,
  });
  const isOn = connection.status === "active" || connection.status === "error";
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="connectionId" value={connection.id} />
    </>
  );

  return (
    <>
      <div className="flex flex-col gap-2">
        <h4 className="text-base font-semibold break-words">{where}</h4>
        <div className="flex flex-wrap gap-2">
          <Badge tone={LABEL_TONE[label]}>{t(`badges.${label}`)}</Badge>
          {provider.isMock ? <Badge tone={LABEL_TONE.mock}>{t("badges.mock")}</Badge> : null}
        </div>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-muted-foreground">{t("lastSync")}</dt>
        <dd>
          {connection.last_synced_at
            ? formatDateTime(connection.last_synced_at)
            : t("lastSyncNever")}
        </dd>
        {connection.last_error_code ? (
          <>
            <dt className="text-muted-foreground">{t("lastError")}</dt>
            <dd>{t(`errorCodes.${connection.last_error_code}`)}</dd>
          </>
        ) : null}
      </dl>
      <div className="flex flex-wrap items-start gap-2">
        {isOn && provider.platformOn ? (
          <ActionForm action={requestIntegrationSync}>
            {hidden}
            <SubmitButton>{t("syncNow")}</SubmitButton>
          </ActionForm>
        ) : null}
        <ActionForm action={setIntegrationStatus}>
          {hidden}
          <input type="hidden" name="status" value={isOn ? "disabled" : "active"} />
          <SubmitButton variant="secondary">{isOn ? t("pause") : t("switchOn")}</SubmitButton>
        </ActionForm>
        <DeleteConnectionControl
          orgSlug={orgSlug}
          connectionId={connection.id}
          providerName={providerName}
          where={where}
          canUseMfa={canUseMfa}
          mfa={mfa}
        />
      </div>
      {provider.isMock ? (
        <ConnectionSettingsForm
          orgSlug={orgSlug}
          provider={provider.provider}
          providerName={providerName}
          connection={{ locationId: connection.location_id ?? "", config: connection.config }}
          places={places}
        />
      ) : (
        <p className="text-muted-foreground text-sm">{t("noSettings")}</p>
      )}
      <CredentialForm
        orgSlug={orgSlug}
        connectionId={connection.id}
        providerName={providerName}
        hasCredential={connection.hasCredential}
        needsCredential={requiresCredential}
        canUseMfa={canUseMfa}
        mfa={mfa}
      />
    </>
  );
}
