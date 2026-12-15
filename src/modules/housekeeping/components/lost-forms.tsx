import { getTranslations } from "next-intl/server";
import { Luggage } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { isoToLondonLocal } from "@/core/time";
import { logLostItem, setLostOwner, setLostStatus } from "../actions";
import { LOST_CATEGORIES } from "../lost";

/** Log an item found at a property: in a room, or in a public area when no room is chosen. */
export async function LostItemForm({
  orgSlug,
  locationId,
  rooms,
  roomId,
}: {
  orgSlug: string;
  locationId: string;
  rooms: { id: string; number: string }[];
  roomId: string | null;
}) {
  const t = await getTranslations("housekeeping");
  const now = isoToLondonLocal(new Date().toISOString());
  return (
    <ActionForm action={logLostItem}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <ClientIdField />
      <Field id="lost-description" label={t("lost.description")} hint={t("lost.descriptionHint")}>
        <Input name="description" required minLength={3} maxLength={300} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="lost-category" label={t("lost.category")}>
          <Select name="category" defaultValue="other">
            {LOST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`lost.categories.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="lost-room" label={t("lost.where")}>
          <Select name="roomId" defaultValue={roomId ?? ""}>
            <option value="">{t("lost.publicArea")}</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {t("roomTitle", { number: r.number })}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="lost-found-at" label={t("lost.foundAt")}>
          <Input name="foundAt" type="datetime-local" required defaultValue={now} max={now} />
        </Field>
        <Field
          id="lost-storage"
          label={t("lost.keptIn")}
          optionalLabel={t("setup.optional")}
          hint={t("lost.keptInHint")}
        >
          <Input name="storage" maxLength={120} />
        </Field>
      </div>
      <SubmitButton variant="accent" className="w-full sm:w-auto sm:self-start">
        <Luggage aria-hidden />
        {t("lost.save")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Close an item: claimed (still open), returned or handed to the police. Managers only. */
export async function LostOutcomeForms({
  orgSlug,
  itemId,
  statuses,
}: {
  orgSlug: string;
  itemId: string;
  statuses: readonly ("claimed" | "returned" | "handed_to_police")[];
}) {
  const t = await getTranslations("housekeeping");
  return (
    <ActionForm action={setLostStatus}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="itemId" value={itemId} />
      <Field
        id="lost-outcome-note"
        label={t("lost.outcomeNote")}
        optionalLabel={t("setup.optional")}
      >
        <Textarea name="note" rows={2} maxLength={500} />
      </Field>
      <div className="flex flex-wrap gap-2">
        {statuses.map((s) => (
          <SubmitButton key={s} name="status" value={s} size="md" variant="secondary">
            {t(`lost.mark.${s}`)}
          </SubmitButton>
        ))}
      </div>
    </ActionForm>
  );
}

/** Dispose of an item, with a reason (needs the disposal permission). */
export async function LostDisposeForm({ orgSlug, itemId }: { orgSlug: string; itemId: string }) {
  const t = await getTranslations("housekeeping");
  return (
    <ActionForm action={setLostStatus}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="status" value="disposed" />
      <Field id="lost-dispose-reason" label={t("lost.disposeReason")} hint={t("lost.disposeHint")}>
        <Textarea name="note" rows={2} maxLength={500} required />
      </Field>
      <SubmitButton size="md" variant="destructive" className="self-start">
        {t("lost.dispose")}
      </SubmitButton>
    </ActionForm>
  );
}

/** The owner's name and contact details (managers only; deleted 90 days after the item closes). */
export async function LostOwnerForm({
  orgSlug,
  itemId,
  values,
}: {
  orgSlug: string;
  itemId: string;
  values: { name: string; contact: string };
}) {
  const t = await getTranslations("housekeeping");
  return (
    <ActionForm action={setLostOwner}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="itemId" value={itemId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="lost-owner-name" label={t("lost.ownerName")} optionalLabel={t("setup.optional")}>
          <Input name="name" maxLength={120} defaultValue={values.name} autoComplete="off" />
        </Field>
        <Field
          id="lost-owner-contact"
          label={t("lost.ownerContact")}
          optionalLabel={t("setup.optional")}
        >
          <Input name="contact" maxLength={200} defaultValue={values.contact} autoComplete="off" />
        </Field>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("lost.saveOwner")}
      </SubmitButton>
    </ActionForm>
  );
}
