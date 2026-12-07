"use client";

import { createContext, useContext, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import {
  assignActionItem,
  releaseActionItem,
  snoozeActionItem,
  takeActionItem,
  unsnoozeActionItem,
} from "@/core/action-centre-actions";

type Assignee = { user_id: string; name: string };

const AssigneesContext = createContext<Assignee[]>([]);

/**
 * Sends the list of people who can own an item to the browser once for the whole list,
 * instead of once per item (with 70 items and 70 people that was ~5,000 options).
 */
export function AssigneesProvider({
  assignees,
  children,
}: {
  assignees: Assignee[];
  children: React.ReactNode;
}) {
  return <AssigneesContext.Provider value={assignees}>{children}</AssigneesContext.Provider>;
}

/**
 * A manager's controls for one Action Centre item (take, release, give to, snooze).
 * The forms are only drawn once the person opens "Manage", so a long list stays light.
 */
export function ManagePanel({
  slug,
  kind,
  refId,
  title,
  ownerId,
  meId,
  snoozed,
}: {
  slug: string;
  kind: string;
  refId: string;
  title: string;
  ownerId: string | null;
  meId: string;
  snoozed: boolean;
}) {
  const t = useTranslations("actionCentre");
  const assignees = useContext(AssigneesContext);
  const [open, setOpen] = useState(false);
  const key = `${kind}-${refId}`;
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="ref" value={refId} />
    </>
  );
  return (
    <details className="group" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="bg-surface-muted text-primary hover:bg-tint inline-flex min-h-11 w-fit cursor-pointer list-none items-center rounded-full px-3.5 text-sm font-semibold sm:min-h-9 [&::-webkit-details-marker]:hidden">
        {t("manage")}
        <span className="sr-only">: {title}</span>
      </summary>
      {open ? (
        <div className="mt-2 flex flex-wrap items-end gap-3">
          {ownerId === meId ? (
            <ActionForm action={releaseActionItem} className="gap-2">
              {hidden}
              <SubmitButton size="sm" variant="secondary" className="h-11 sm:h-9">
                {t("release")}
              </SubmitButton>
            </ActionForm>
          ) : (
            <ActionForm action={takeActionItem} className="gap-2">
              {hidden}
              <SubmitButton size="sm" variant="secondary" className="h-11 sm:h-9">
                {t("take")}
              </SubmitButton>
            </ActionForm>
          )}
          {assignees.length > 0 ? (
            <ActionForm action={assignActionItem} className="flex-row items-end gap-2">
              {hidden}
              <Field id={`owner-${key}`} label={t("giveTo")}>
                <Select
                  name="owner"
                  required
                  defaultValue={ownerId ?? ""}
                  className="h-11 text-sm sm:h-9"
                >
                  <option value="" disabled>
                    {t("choosePerson")}
                  </option>
                  {assignees.map((a) => (
                    <option key={a.user_id} value={a.user_id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <SubmitButton size="sm" variant="secondary" className="h-11 sm:h-9">
                {t("give")}
              </SubmitButton>
            </ActionForm>
          ) : null}
          {snoozed ? (
            <ActionForm action={unsnoozeActionItem} className="gap-2">
              {hidden}
              <SubmitButton size="sm" variant="secondary" className="h-11 sm:h-9">
                {t("unsnooze")}
              </SubmitButton>
            </ActionForm>
          ) : (
            <ActionForm action={snoozeActionItem} className="flex-row flex-wrap items-end gap-2">
              {hidden}
              <Field id={`for-${key}`} label={t("snoozeFor")}>
                <Select name="for" defaultValue="1" className="h-11 text-sm sm:h-9">
                  <option value="1">{t("snoozeOptions.1")}</option>
                  <option value="4">{t("snoozeOptions.4")}</option>
                  <option value="tomorrow">{t("snoozeOptions.tomorrow")}</option>
                </Select>
              </Field>
              <Field id={`note-${key}`} label={t("snoozeNote")}>
                <Input name="note" maxLength={200} className="h-11 text-sm sm:h-9" />
              </Field>
              <SubmitButton size="sm" variant="secondary" className="h-11 sm:h-9">
                {t("snooze")}
              </SubmitButton>
            </ActionForm>
          )}
        </div>
      ) : null}
    </details>
  );
}
