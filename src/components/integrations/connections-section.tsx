import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, Badge } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { requestIntegrationSync, setIntegrationStatus } from "@/core/integrations/actions";
import { ACCOUNTS_PROVIDERS } from "@/core/integrations/accounts/provider";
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
 * Settings → Integrations → Connections: every real provider the platform knows, labelled
 * honestly, and the business's connections to it; test stand-ins only in development or once connected. A mock is always labelled as a mock and a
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
  const connectionsOf = (key: string) => overview.connections.filter((c) => c.provider === key);
  // The test stand-ins are for development only: customers never see one, unless it is already
  // connected, so it can still be managed (owner, 24/12/2026).
  // Xero has keys of its own for each company and its own page: Finance shows it (AccountsConnections).
  const elsewhere: readonly string[] = ACCOUNTS_PROVIDERS;
  const shown = overview.providers.filter(
    (p) =>
      !elsewhere.includes(p.provider) &&
      (!p.isMock || providerAvailable(p) || connectionsOf(p.provider).length > 0),
  );

  return (
    <TintBox
      heading="h2"
      title={t("title")}
      count={shown.length}
      description={
        shown.some((p) => p.isMock)
          ? `${t("description")} ${t("descriptionTest")}`
          : t("description")
      }
      tone="mauve"
    >
      {platformOn ? null : (
        <BoxBody>
          <Alert tone="info" live={false}>
            {t("platformOff")}
          </Alert>
        </BoxBody>
      )}
      <ul className="divide-border border-border divide-y border-t">
        {shown.map((p) => (
          <li key={p.provider} data-provider={p.provider} className="min-w-0 px-5 py-4">
            <ProviderRow
              t={t}
              orgSlug={orgSlug}
              provider={p}
              connections={connectionsOf(p.provider)}
              places={places}
              canUseMfa={canUseMfa}
              mfa={mfa}
            />
          </li>
        ))}
      </ul>
    </TintBox>
  );
}

function ProviderRow({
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
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h3 className="font-semibold break-words">{name}</h3>
          <p className="text-muted-foreground text-sm">{kindName}</p>
        </div>
        <div className="flex flex-wrap gap-x-4">
          {providerBadges(provider).map((b) => (
            <Badge key={b} tone={LABEL_TONE[b]}>
              {t(`badges.${b}`)}
            </Badge>
          ))}
        </div>
      </div>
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
    </div>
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
        <h4 className="font-semibold break-words">{where}</h4>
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
            <SubmitButton variant="secondary">{t("syncNow")}</SubmitButton>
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
