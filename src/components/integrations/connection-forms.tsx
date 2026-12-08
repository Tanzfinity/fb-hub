"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import {
  deleteIntegrationConnection,
  saveIntegrationSettings,
  setIntegrationCredential,
} from "@/core/integrations/actions";

export const SIMULATE_OPTIONS = [
  "none",
  "timeout",
  "auth",
  "rate_limited",
  "fault",
  "partial",
] as const;
type Simulate = (typeof SIMULATE_OPTIONS)[number];

/** The settings a mock provider takes (src/core/integrations/providers/mock.ts). */
export type MockSettings = { reference: string; simulate: Simulate };

/** Reads a mock connection's saved settings, falling back to the defaults. */
export function mockSettings(config: unknown): MockSettings {
  const c = (config && typeof config === "object" ? config : {}) as Record<string, unknown>;
  const simulate = SIMULATE_OPTIONS.includes(c.simulate as Simulate)
    ? (c.simulate as Simulate)
    : "none";
  return { reference: typeof c.reference === "string" ? c.reference : "", simulate };
}

/** Builds the settings JSON the action takes; an empty reference is left out. */
export function mockConfigJson(s: MockSettings): string {
  const ref = s.reference.trim();
  return JSON.stringify(ref ? { simulate: s.simulate, reference: ref } : { simulate: s.simulate });
}

function useDisclosure(firstFieldId: string) {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLSpanElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (open && !opened.current) document.getElementById(firstFieldId)?.focus();
    else if (!open && opened.current) toggleRef.current?.querySelector("button")?.focus();
    opened.current = open;
  }, [open, firstFieldId]);
  return { open, setOpen, toggleRef };
}

/**
 * Create a connection (with a "where" choice) or change an existing one's settings. Only the
 * mock providers' non-secret settings exist so far; the form sends them as JSON to
 * saveIntegrationSettings, which refuses anything that looks like a secret.
 */
export function ConnectionSettingsForm({
  orgSlug,
  provider,
  providerName,
  connection,
  places,
}: {
  orgSlug: string;
  provider: string;
  providerName: string;
  /** Present when editing: the connection's property ("" for the whole business) and settings. */
  connection?: { locationId: string; config: unknown };
  /** Where a new connection can be: the whole business and the properties this person reaches. */
  places: { id: string; name: string }[];
}) {
  const t = useTranslations("integrationSettings.connections");
  const id = useId();
  const editing = connection !== undefined;
  const firstField = editing ? `${id}-reference` : `${id}-where`;
  const { open, setOpen, toggleRef } = useDisclosure(firstField);
  const [settings, setSettings] = useState<MockSettings>(() => mockSettings(connection?.config));
  const formId = `${id}-form`;
  const title = editing
    ? t("settingsTitle", { provider: providerName })
    : t("addTitle", { provider: providerName });

  return (
    <div className="flex w-full flex-col gap-4">
      <span ref={toggleRef} className="contents">
        <Button
          type="button"
          variant="secondary"
          aria-expanded={open}
          aria-controls={formId}
          onClick={() => setOpen(!open)}
        >
          {editing ? t("settings") : t("add")}
        </Button>
      </span>
      {open ? (
        <section
          id={formId}
          aria-label={title}
          className="border-border flex flex-col gap-4 rounded-md border p-4"
        >
          <h4 className="text-base font-semibold">{title}</h4>
          <ActionForm
            action={saveIntegrationSettings}
            onSuccess={() => setOpen(false)}
            className="grid gap-4 sm:grid-cols-2"
          >
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="provider" value={provider} />
            <input type="hidden" name="config" value={mockConfigJson(settings)} />
            {editing ? (
              <input type="hidden" name="locationId" value={connection.locationId} />
            ) : (
              <Field id={`${id}-where`} label={t("where")}>
                <Select name="locationId" defaultValue="">
                  <option value="">{t("scopeBusiness")}</option>
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field
              id={`${id}-reference`}
              label={t("reference")}
              optionalLabel={t("optional")}
              hint={t("referenceHint")}
            >
              <Input
                maxLength={40}
                autoComplete="off"
                value={settings.reference}
                onChange={(e) => setSettings({ ...settings, reference: e.target.value })}
              />
            </Field>
            <Field id={`${id}-simulate`} label={t("simulate")} hint={t("simulateHint")}>
              <Select
                value={settings.simulate}
                onChange={(e) => setSettings({ ...settings, simulate: e.target.value as Simulate })}
              >
                {SIMULATE_OPTIONS.map((o) => (
                  <option key={o} value={o}>
                    {t(`simulateOptions.${o}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <SubmitButton>{t("save")}</SubmitButton>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t("cancel")}
              </Button>
            </div>
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}

/**
 * Store or replace the connection's credential. It goes to Vault and is never shown again.
 * Needs two-step sign-in: without it the field is not offered and `mfa` (the shared two-step
 * prompt, rendered on the server) shows instead; the action refuses too.
 */
export function CredentialForm({
  orgSlug,
  connectionId,
  providerName,
  hasCredential,
  needsCredential,
  canUseMfa,
  mfa,
}: {
  orgSlug: string;
  connectionId: string;
  providerName: string;
  hasCredential: boolean;
  needsCredential: boolean;
  canUseMfa: boolean;
  mfa: React.ReactNode;
}) {
  const t = useTranslations("integrationSettings.connections.credential");
  const id = useId();
  const { open, setOpen, toggleRef } = useDisclosure(`${id}-credential`);
  const formId = `${id}-form`;

  return (
    <div className="flex w-full flex-col gap-3">
      <p className="text-sm">
        {hasCredential ? t("saved") : t("none")}{" "}
        <span className="text-muted-foreground">
          {needsCredential ? t("hint") : `${t("mockHint")} ${t("hint")}`}
        </span>
      </p>
      <span ref={toggleRef} className="contents">
        <Button
          type="button"
          variant="secondary"
          aria-expanded={open}
          aria-controls={formId}
          className="self-start"
          onClick={() => setOpen(!open)}
        >
          {hasCredential ? t("replace") : t("set")}
        </Button>
      </span>
      {open ? (
        <section
          id={formId}
          aria-label={`${t("title")}: ${providerName}`}
          className="border-border flex flex-col gap-4 rounded-md border p-4"
        >
          {canUseMfa ? (
            <ActionForm action={setIntegrationCredential} onSuccess={() => setOpen(false)}>
              <input type="hidden" name="orgSlug" value={orgSlug} />
              <input type="hidden" name="connectionId" value={connectionId} />
              <Field id={`${id}-credential`} label={t("label")} hint={t("hint")}>
                <Input
                  name="credential"
                  type="password"
                  required
                  maxLength={4000}
                  autoComplete="new-password"
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                <SubmitButton>{t("save")}</SubmitButton>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  {t("cancel")}
                </Button>
              </div>
            </ActionForm>
          ) : (
            <>
              <p id={`${id}-credential`} tabIndex={-1} className="text-sm">
                {t("needsMfa")}
              </p>
              {mfa}
              <div>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  {t("cancel")}
                </Button>
              </div>
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}

/** "Remove connection", confirmed in the page. Needs two-step sign-in. */
export function DeleteConnectionControl({
  orgSlug,
  connectionId,
  providerName,
  where,
  canUseMfa,
  mfa,
}: {
  orgSlug: string;
  connectionId: string;
  providerName: string;
  where: string;
  canUseMfa: boolean;
  mfa: React.ReactNode;
}) {
  const t = useTranslations("integrationSettings.connections.delete");
  const [confirming, setConfirming] = useState(false);
  const questionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLSpanElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    if (confirming) panelRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    else if (wasConfirming.current) buttonRef.current?.querySelector("button")?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  if (!confirming) {
    return (
      <span ref={buttonRef} className="contents">
        <Button type="button" variant="secondary" onClick={() => setConfirming(true)}>
          {t("button")}
        </Button>
      </span>
    );
  }
  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className="border-border flex w-full flex-col gap-3 rounded-md border p-4"
    >
      <p id={questionId} className="text-sm">
        {t("question", { provider: providerName, where })}
      </p>
      <p className="text-muted-foreground text-sm">{t("mfaNote")}</p>
      {canUseMfa ? null : mfa}
      <ActionForm action={deleteIntegrationConnection}>
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="connectionId" value={connectionId} />
        <div ref={panelRef} className="flex flex-wrap gap-2">
          {canUseMfa ? <SubmitButton variant="destructive">{t("yes")}</SubmitButton> : null}
          <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
            {t("keep")}
          </Button>
        </div>
      </ActionForm>
    </div>
  );
}
