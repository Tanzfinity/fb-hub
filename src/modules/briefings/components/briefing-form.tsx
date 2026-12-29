"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { publishBriefing } from "../actions";

/** Managers write today's (or an upcoming) briefing for a property, department or everyone. */
export function BriefingForm({
  orgSlug,
  locations,
  departments,
  wholePropertyIds,
  defaultLocationId,
  allowEveryone,
  today,
  maxDate,
}: {
  orgSlug: string;
  locations: { id: string; name: string }[];
  departments: { id: string; name: string; location_id: string | null }[];
  /** Properties where the person may brief every department at once. */
  wholePropertyIds: string[];
  defaultLocationId: string | null;
  allowEveryone: boolean;
  today: string;
  maxDate: string;
}) {
  const t = useTranslations("briefings");
  const [locationId, setLocationId] = useState(defaultLocationId ?? locations[0]?.id ?? "");
  const everyDepartment = !locationId || wholePropertyIds.includes(locationId);
  const siteDepartments = departments.filter((d) => d.location_id === locationId);

  return (
    <ActionForm action={publishBriefing} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="briefing-date">{t("form.date")}</Label>
          <Input
            id="briefing-date"
            name="briefingDate"
            type="date"
            required
            defaultValue={today}
            min={today}
            max={maxDate}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="briefing-location">{t("form.location")}</Label>
          <Select
            id="briefing-location"
            name="locationId"
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
          >
            {allowEveryone ? <option value="">{t("form.everyProperty")}</option> : null}
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="briefing-department">{t("form.department")}</Label>
          <Select
            id="briefing-department"
            name="departmentId"
            defaultValue=""
            key={locationId}
            disabled={!locationId}
            required={!!locationId && !everyDepartment}
          >
            {everyDepartment ? <option value="">{t("form.everyDepartment")}</option> : null}
            {siteDepartments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="briefing-title">{t("form.title")}</Label>
        <Input
          id="briefing-title"
          name="title"
          required
          minLength={3}
          maxLength={120}
          placeholder={t("form.titlePlaceholder")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="briefing-body">{t("form.body")}</Label>
        <Textarea
          id="briefing-body"
          name="body"
          required
          rows={10}
          maxLength={4000}
          placeholder={t("form.bodyPlaceholder")}
          aria-describedby="briefing-body-hint"
        />
        <p id="briefing-body-hint" className="text-muted-foreground text-sm">
          {t("form.bodyHint")}
        </p>
      </div>
      <CheckboxTile
        name="requiresAck"
        value="on"
        defaultChecked
        label={t("form.requiresAck")}
        hint={t("form.requiresAckHint")}
      />
      <CheckboxTile
        name="allowReplies"
        value="on"
        label={t("form.allowReplies")}
        hint={t("form.allowRepliesHint")}
      />
      <p className="text-muted-foreground text-sm">{t("form.immutable")}</p>
      <SubmitButton className="w-full sm:w-auto sm:self-start">{t("form.submit")}</SubmitButton>
    </ActionForm>
  );
}
