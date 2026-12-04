import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label, Textarea } from "@/components/ui/form-controls";
import { saveSpace } from "../actions";
import type { Space } from "../data";

/** Add or change a room (events managers). Works without JavaScript. */
export async function SpaceForm({
  orgSlug,
  locationId,
  space,
}: {
  orgSlug: string;
  locationId: string | null;
  space: Space | null;
}) {
  const t = await getTranslations("events.rooms");
  const te = await getTranslations("events");
  const id = space?.id ?? "new";
  const optional = (
    <span className="text-muted-foreground ml-1 font-normal">({te("optional")})</span>
  );
  return (
    <ActionForm action={saveSpace}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {space ? <input type="hidden" name="spaceId" value={space.id} /> : null}
      {!space && locationId ? <input type="hidden" name="locationId" value={locationId} /> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`room-name-${id}`}>{t("name")}</Label>
          <Input
            id={`room-name-${id}`}
            name="name"
            required
            minLength={2}
            maxLength={80}
            defaultValue={space?.name ?? ""}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`room-seated-${id}`}>
            {t("seated")}
            {optional}
          </Label>
          <Input
            id={`room-seated-${id}`}
            name="seated"
            inputMode="numeric"
            defaultValue={space?.capacity_seated ?? ""}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`room-standing-${id}`}>
            {t("standing")}
            {optional}
          </Label>
          <Input
            id={`room-standing-${id}`}
            name="standing"
            inputMode="numeric"
            defaultValue={space?.capacity_standing ?? ""}
          />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`room-notes-${id}`}>
          {t("notes")}
          {optional}
        </Label>
        <Textarea
          id={`room-notes-${id}`}
          name="notes"
          rows={2}
          maxLength={1000}
          defaultValue={space?.notes ?? ""}
        />
      </div>
      <SubmitButton size="sm" className="self-start">
        {space ? t("save") : t("add")}
      </SubmitButton>
    </ActionForm>
  );
}
