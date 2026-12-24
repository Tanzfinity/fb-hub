"use client";

import { createContext, useContext, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { Button } from "@/components/ui/button";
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
 * A manager's controls for one Action Centre item (take, release, give to, snooze): a "More"
 * button at the end of the row, and the forms on a line of their own under it.
 * The forms are only drawn once the person opens "More", so a long list stays light.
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
    <>
      <Button
        type="button"
        variant="ghost"
        className="mr-1 px-3 md:mr-2"
        aria-expanded={open}
        aria-controls={`manage-${key}`}
        onClick={() => setOpen(!open)}
      >
        <span>
          {t("more")}
          <span className="sr-only">
            : {t("manage")}, {title}
          </span>
        </span>
      </Button>
      {open ? (
        <div
          id={`manage-${key}`}
          role="group"
          aria-label={t("manage")}
          className="border-border flex basis-full flex-wrap items-end gap-3 border-t px-5 pt-3 pb-4"
        >
          {ownerId === meId ? (
            <ActionForm action={releaseActionItem} className="gap-2">
              {hidden}
              <SubmitButton variant="secondary">{t("release")}</SubmitButton>
            </ActionForm>
          ) : (
            <ActionForm action={takeActionItem} className="gap-2">
              {hidden}
              <SubmitButton variant="secondary">{t("take")}</SubmitButton>
            </ActionForm>
          )}
          {assignees.length > 0 ? (
            <ActionForm action={assignActionItem} className="flex-row items-end gap-2">
              {hidden}
              <Field id={`owner-${key}`} label={t("giveTo")}>
                <Select name="owner" required defaultValue={ownerId ?? ""}>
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
              <SubmitButton variant="secondary">{t("give")}</SubmitButton>
            </ActionForm>
          ) : null}
          {snoozed ? (
            <ActionForm action={unsnoozeActionItem} className="gap-2">
              {hidden}
              <SubmitButton variant="secondary">{t("unsnooze")}</SubmitButton>
            </ActionForm>
          ) : (
            <ActionForm action={snoozeActionItem} className="flex-row flex-wrap items-end gap-2">
              {hidden}
              <Field id={`for-${key}`} label={t("snoozeFor")}>
                <Select name="for" defaultValue="1">
                  <option value="1">{t("snoozeOptions.1")}</option>
                  <option value="4">{t("snoozeOptions.4")}</option>
                  <option value="tomorrow">{t("snoozeOptions.tomorrow")}</option>
                </Select>
              </Field>
              <Field id={`note-${key}`} label={t("snoozeNote")}>
                <Input name="note" maxLength={200} />
              </Field>
              <SubmitButton variant="secondary">{t("snooze")}</SubmitButton>
            </ActionForm>
          )}
        </div>
      ) : null}
    </>
  );
}
