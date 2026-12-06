"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { disconnect, saveConnection } from "../actions";
import { ENDPOINT_KEYS } from "../schemas";

type LiveDetails = {
  siteId: string | null;
  interfaceId: number | null;
  operatorCode: string | null;
  endpointKey: string | null;
  roomsToSell: number | null;
};

/**
 * "Set up RezLynx": opens the connection form for one property. The password is never read
 * back: when a live connection exists the form says "Password saved" and offers to replace
 * it. A new password needs two-step sign-in; without it, `mfa` (the shared two-step prompt,
 * rendered on the server) shows in the password's place.
 */
export function ConnectionForm({
  orgSlug,
  locationId,
  propertyName,
  details,
  passwordSaved,
  canSetPassword,
  mfa,
}: {
  orgSlug: string;
  locationId: string;
  propertyName: string;
  details: LiveDetails;
  passwordSaved: boolean;
  canSetPassword: boolean;
  mfa: React.ReactNode;
}) {
  const t = useTranslations("pms");
  const [open, setOpen] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const id = useId();
  const formId = `${id}-form`;
  const toggleRef = useRef<HTMLDivElement>(null);
  const opened = useRef(false);

  useEffect(() => {
    // Focus the first field when the form opens (not on the first render).
    if (open && !opened.current) document.getElementById(`${id}-site`)?.focus();
    opened.current = open;
  }, [open, id]);

  useEffect(() => {
    if (replacing) document.getElementById(`${id}-password`)?.focus();
  }, [replacing, id]);

  const askPassword = !passwordSaved || replacing;
  // While a password is asked for (none saved yet, or replacing it) and this session cannot set
  // one, Save stays off: the two-step prompt shows instead, and saving would silently keep
  // the old password (or fail without one).
  const blocked = askPassword && !canSetPassword;

  function close() {
    setOpen(false);
    setReplacing(false);
    toggleRef.current?.querySelector("button")?.focus();
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <div ref={toggleRef}>
        <Button
          type="button"
          variant="secondary"
          aria-expanded={open}
          aria-controls={formId}
          onClick={() => (open ? close() : setOpen(true))}
        >
          {t("setUp")}
        </Button>
      </div>
      {open ? (
        <section
          id={formId}
          aria-label={`${t("form.title")}: ${propertyName}`}
          className="border-border flex flex-col gap-4 rounded-md border p-4"
        >
          <h3 className="text-base font-semibold">{t("form.title")}</h3>
          <p className="text-muted-foreground text-sm">{t("form.help")}</p>
          <Alert tone="info">{t("form.liveNote")}</Alert>
          <ActionForm
            action={saveConnection}
            onSuccess={close}
            className="grid gap-4 sm:grid-cols-2"
          >
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="locationId" value={locationId} />
            <input type="hidden" name="mode" value="live" />
            <Field id={`${id}-site`} label={t("form.siteId")}>
              <Input
                name="siteId"
                required
                maxLength={32}
                autoComplete="off"
                defaultValue={details.siteId ?? ""}
              />
            </Field>
            <Field id={`${id}-interface`} label={t("form.interfaceId")}>
              <Input
                name="interfaceId"
                type="number"
                inputMode="numeric"
                required
                min={1}
                max={99999}
                step={1}
                defaultValue={details.interfaceId ?? ""}
              />
            </Field>
            <Field id={`${id}-operator`} label={t("form.operatorCode")}>
              <Input
                name="operatorCode"
                required
                maxLength={40}
                autoComplete="off"
                defaultValue={details.operatorCode ?? ""}
              />
            </Field>
            <div className="flex flex-col gap-2">
              {askPassword && canSetPassword ? (
                <Field id={`${id}-password`} label={t("form.password")}>
                  <Input
                    name="password"
                    type="password"
                    required
                    maxLength={128}
                    autoComplete="new-password"
                  />
                </Field>
              ) : null}
              {passwordSaved && !replacing ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">{t("form.password")}</p>
                  <p className="text-sm">{t("form.passwordSaved")}</p>
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setReplacing(true)}
                    >
                      {t("form.replacePassword")}
                    </Button>
                  </div>
                </div>
              ) : null}
              {passwordSaved && replacing ? (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setReplacing(false)}
                  >
                    {t("form.keepPassword")}
                  </Button>
                </div>
              ) : null}
            </div>
            {askPassword && !canSetPassword ? <div className="sm:col-span-2">{mfa}</div> : null}
            <Field id={`${id}-endpoint`} label={t("form.endpoint")}>
              <Select
                name="endpointKey"
                required
                defaultValue={details.endpointKey ?? ENDPOINT_KEYS[0]}
              >
                {ENDPOINT_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {t(`form.endpoints.${key}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id={`${id}-rooms`}
              label={t("form.rooms")}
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
                defaultValue={details.roomsToSell ?? ""}
              />
            </Field>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <SubmitButton disabled={blocked}>{t("form.save")}</SubmitButton>
              <Button type="button" size="lg" variant="ghost" onClick={close}>
                {t("form.cancel")}
              </Button>
            </div>
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}

/** "Disconnect", confirmed in the page (not the browser's confirm box). */
export function DisconnectControl({
  orgSlug,
  locationId,
  propertyName,
}: {
  orgSlug: string;
  locationId: string;
  propertyName: string;
}) {
  const t = useTranslations("pms");
  const [confirming, setConfirming] = useState(false);
  const questionId = useId();
  const confirmRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLSpanElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    if (confirming) confirmRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    else if (wasConfirming.current) buttonRef.current?.querySelector("button")?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  if (!confirming) {
    return (
      <span ref={buttonRef} className="contents">
        <Button type="button" variant="secondary" onClick={() => setConfirming(true)}>
          {t("disconnect")}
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
        {t("disconnectQuestion", { property: propertyName })}
      </p>
      <ActionForm action={disconnect}>
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="locationId" value={locationId} />
        <div ref={confirmRef} className="flex flex-wrap gap-2">
          <SubmitButton size="sm" variant="destructive">
            {t("disconnectYes")}
          </SubmitButton>
          <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            {t("disconnectKeep")}
          </Button>
        </div>
      </ActionForm>
    </div>
  );
}
