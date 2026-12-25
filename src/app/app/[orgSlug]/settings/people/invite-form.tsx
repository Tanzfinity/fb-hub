"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "@/components/ui/link";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/forms/submit-button";
import type { ActionResult } from "@/core/action-result";
import { inviteMember } from "../actions";
import { DepartmentPicker } from "./department-picker";

type Option = { id: string; name: string };
type DepartmentOption = Option & { locationId: string | null };

export function InviteForm({
  orgSlug,
  roles,
  locations,
  anywhere,
  departments,
  defaultRoleId,
  cancel,
}: {
  orgSlug: string;
  roles: Option[];
  locations: Option[];
  /** Whether the person may invite into any property, or none. Otherwise one of `locations`. */
  anywhere: boolean;
  departments: DepartmentOption[];
  defaultRoleId?: string;
  /** Closes the form: an ordinary link, so Back works too. */
  cancel: { href: string; label: string };
}) {
  const t = useTranslations("settings.people");
  const { state, formAction: action, formRef } = useKeptForm<ActionResult>(inviteMember, {});
  const [copied, setCopied] = useState(false);
  const [locationId, setLocationId] = useState(anywhere ? "" : (locations[0]?.id ?? ""));
  const here = departments.filter((d) => locationId !== "" && d.locationId === locationId);

  return (
    <div className="flex flex-col gap-4">
      {state.status === "error" && state.message ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}

      {state.status === "success" && state.link ? (
        <div
          key={state.at}
          className="border-border flex flex-col gap-3 border-b pb-5"
          role="status"
        >
          <p className="font-semibold">{state.message}</p>
          <p className="text-muted-foreground text-sm">{t("linkHelp")}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              readOnly
              value={state.link}
              aria-label={t("linkLabel")}
              onFocus={(e) => e.currentTarget.select()}
              className="font-mono text-sm"
            />
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(state.link!);
                setCopied(true);
                setTimeout(() => setCopied(false), 2500);
              }}
            >
              {copied ? t("copied") : t("copy")}
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">{t("linkOnce")}</p>
        </div>
      ) : null}

      <form ref={formRef} action={action} className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <div className="sm:col-span-2">
          <Field id="invite-email" label={t("email")}>
            <Input name="email" type="email" required autoComplete="off" inputMode="email" />
          </Field>
        </div>
        <Field id="invite-role" label={t("role")}>
          <Select name="roleId" required defaultValue={defaultRoleId}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="invite-location" label={t("location")}>
          <Select
            name="locationId"
            value={locationId}
            onChange={(e) => setLocationId(e.currentTarget.value)}
          >
            {anywhere ? <option value="">{t("noLocation")}</option> : null}
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        {here.length > 0 ? (
          <fieldset className="flex flex-col gap-1 sm:col-span-2">
            <legend className="mb-1 text-sm font-semibold">{t("inviteDepartments")}</legend>
            <DepartmentPicker
              key={locationId}
              idPrefix="invite-departments"
              deptName="departmentIds"
              primaryName="primaryDepartmentId"
              departments={here.map((d) => ({ id: d.id, name: d.name, archived: false }))}
            />
          </fieldset>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <SubmitButton>{t("createLink")}</SubmitButton>
          <Button asChild variant="secondary">
            <Link href={cancel.href}>{cancel.label}</Link>
          </Button>
        </div>
      </form>
    </div>
  );
}
