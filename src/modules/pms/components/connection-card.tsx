import { getTranslations } from "next-intl/server";
import { Hotel } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { formatDateTime } from "@/core/time";
import { saveConnection, setRooms, syncNow } from "../actions";
import type { PmsConnection } from "../queries";
import { syncState, type SyncState } from "../schemas";
import { ConnectionForm, DisconnectControl } from "./connection-form";

const STATE_TONE: Record<SyncState, "neutral" | "success" | "warning" | "danger"> = {
  never: "neutral",
  ok: "success",
  partial: "warning",
  auth: "danger",
  timeout: "danger",
  fault: "danger",
};

/** One property's hotel system connection: status, last sync, mode and what can be done. */
export async function ConnectionCard({
  orgSlug,
  property,
  connection,
  canSetPassword,
  mfa,
}: {
  orgSlug: string;
  property: { id: string; name: string };
  connection: PmsConnection | null;
  canSetPassword: boolean;
  mfa: React.ReactNode;
}) {
  const t = await getTranslations("pms");
  const state = connection ? syncState(connection) : null;
  const mode = connection?.mode ?? "none";
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={property.id} />
    </>
  );

  return (
    <Card>
      <CardHeader className="flex-row items-start gap-4">
        <span className="bg-surface-muted flex size-11 shrink-0 items-center justify-center rounded-full">
          <Hotel className="size-5" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <CardTitle className="break-words">{property.name}</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Badge tone={mode === "live" ? "accent" : mode === "practice" ? "info" : "neutral"}>
              {t(`mode.${mode}`)}
            </Badge>
            {state ? <Badge tone={STATE_TONE[state]}>{t(`status.${state}`)}</Badge> : null}
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {connection && state ? (
          <>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-muted-foreground">{t("statusLabel")}</dt>
              <dd>{t(`status.${state}`)}</dd>
              <dt className="text-muted-foreground">{t("lastSyncLabel")}</dt>
              <dd>
                {connection.last_synced_at
                  ? formatDateTime(connection.last_synced_at)
                  : t("lastSyncNever")}
              </dd>
              <dt className="text-muted-foreground">{t("modeLabel")}</dt>
              <dd>{t(`mode.${connection.mode}`)}</dd>
              <dt className="text-muted-foreground">{t("roomsLabel")}</dt>
              <dd>{connection.rooms_to_sell ?? t("roomsNotSet")}</dd>
            </dl>
            {state === "partial" ? (
              <Alert tone="warning" live={false}>
                {t("partialNote")}
              </Alert>
            ) : null}
            {state === "auth" || state === "timeout" || state === "fault" ? (
              <Alert tone="danger" title={t(`status.${state}`)} live={false}>
                {t("errorNote")}
              </Alert>
            ) : null}
            {connection.mode === "practice" ? (
              <p className="text-muted-foreground text-sm">{t("practiceNote")}</p>
            ) : null}
          </>
        ) : (
          <p className="text-muted-foreground text-sm">{t("notSetUp")}</p>
        )}

        <div className="flex flex-wrap items-start gap-2">
          {connection ? (
            <ActionForm action={syncNow}>
              {hidden}
              <input type="hidden" name="mode" value={connection.mode} />
              <SubmitButton size="md">{t("syncNow")}</SubmitButton>
            </ActionForm>
          ) : null}
          {connection?.mode !== "practice" ? (
            <ActionForm action={saveConnection}>
              {hidden}
              <input type="hidden" name="mode" value="practice" />
              {/* Details already entered stay, so going back to live is quick. */}
              <input type="hidden" name="siteId" value={connection?.site_id ?? ""} />
              <input type="hidden" name="interfaceId" value={connection?.interface_id ?? ""} />
              <input type="hidden" name="operatorCode" value={connection?.operator_code ?? ""} />
              <input type="hidden" name="endpointKey" value={connection?.endpoint_key ?? ""} />
              <input type="hidden" name="roomsToSell" value={connection?.rooms_to_sell ?? ""} />
              <SubmitButton size="md" variant={connection ? "secondary" : "primary"}>
                {t("usePractice")}
              </SubmitButton>
            </ActionForm>
          ) : null}
          {connection ? (
            <DisconnectControl
              orgSlug={orgSlug}
              locationId={property.id}
              propertyName={property.name}
            />
          ) : null}
        </div>

        <ConnectionForm
          orgSlug={orgSlug}
          locationId={property.id}
          propertyName={property.name}
          details={{
            siteId: connection?.site_id ?? null,
            interfaceId: connection?.interface_id ?? null,
            operatorCode: connection?.operator_code ?? null,
            endpointKey: connection?.endpoint_key ?? null,
            roomsToSell: connection?.rooms_to_sell ?? null,
          }}
          // Live mode cannot be saved without a stored password, so a live connection has one.
          passwordSaved={connection?.mode === "live"}
          canSetPassword={canSetPassword}
          mfa={mfa}
        />

        {connection ? (
          <ActionForm action={setRooms} className="border-border border-t pt-4">
            {hidden}
            <Field
              id={`rooms-${property.id}`}
              label={t("roomsLabel")}
              optionalLabel={t("form.optional")}
              hint={t("form.roomsHint")}
            >
              <Input
                name="roomsToSell"
                type="number"
                inputMode="numeric"
                min={1}
                max={5000}
                step={1}
                defaultValue={connection.rooms_to_sell ?? ""}
                className="sm:w-40"
              />
            </Field>
            <div>
              <SubmitButton size="md" variant="secondary">
                {t("roomsSave")}
              </SubmitButton>
            </div>
          </ActionForm>
        ) : null}
      </CardContent>
    </Card>
  );
}
