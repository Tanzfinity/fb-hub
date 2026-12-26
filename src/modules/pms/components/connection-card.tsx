import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { formatDateTime, londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import { saveConnection, setRooms, syncNow } from "../actions";
import type { PmsConnection } from "../queries";
import { syncState, type SyncState } from "../schemas";
import { ConnectionForm, DisconnectControl } from "./connection-form";

/** The last sync did not work: the word beside the name is red. */
const FAILED: ReadonlySet<SyncState> = new Set(["auth", "timeout", "fault"]);

/** One property's hotel system connection, as a row of the Hotel PMS box: status, last sync, mode and what can be done. */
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

  const facts =
    connection && state
      ? [
          `${t("statusLabel")}: ${t(`status.${state}`)}`,
          `${t("lastSyncLabel")}: ${
            connection.last_synced_at
              ? formatDateTime(connection.last_synced_at)
              : t("lastSyncNever")
          }`,
          `${t("roomsLabel")}: ${connection.rooms_to_sell ?? t("roomsNotSet")}`,
        ].join(" · ")
      : t("notSetUp");

  return (
    <section aria-label={property.name} className="flex flex-col gap-4 px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="font-semibold break-words">{property.name}</h3>
          <p className="text-muted-foreground text-sm">{facts}</p>
        </div>
        <span
          className={cn("shrink-0 font-bold", state && FAILED.has(state) && "text-(--danger-text)")}
        >
          {t(`mode.${mode}`)}
        </span>
      </div>
      {connection && state ? (
        <>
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
      ) : null}

      <div className="flex flex-wrap items-start gap-2">
        {connection ? (
          <ActionForm action={syncNow}>
            {hidden}
            <input type="hidden" name="mode" value={connection.mode} />
            <SubmitButton size="md" variant="secondary">
              {t("syncNow")}
            </SubmitButton>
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
            <SubmitButton size="md" variant="secondary">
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
          <Field
            id={`rooms-from-${property.id}`}
            label={t("form.roomsFrom")}
            optionalLabel={t("form.optional")}
            hint={t("form.roomsFromHint")}
          >
            <Input name="roomsFrom" type="date" max={londonToday()} className="sm:w-48" />
          </Field>
          <div>
            <SubmitButton size="md" variant="secondary">
              {t("roomsSave")}
            </SubmitButton>
          </div>
        </ActionForm>
      ) : null}
    </section>
  );
}
