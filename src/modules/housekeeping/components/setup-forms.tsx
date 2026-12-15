import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { addRooms, saveRoom, saveRoomType, saveSettings } from "../actions";

export type Option = { id: string; name: string };

export type RoomTypeValues = {
  id: string | null;
  name: string;
  clean_template_id: string | null;
  inspect_template_id: string | null;
  standard_minutes: number | null;
};

/** Add or change a room type (housekeeping managers). Works without JavaScript. */
export async function RoomTypeForm({
  orgSlug,
  locationId,
  values,
  templates,
}: {
  orgSlug: string;
  locationId: string;
  values: RoomTypeValues;
  /** "When needed" checklists at this property; null when Daily Operations is off. */
  templates: Option[] | null;
}) {
  const t = await getTranslations("housekeeping.setup");
  const key = values.id ?? "new";
  return (
    <ActionForm action={saveRoomType}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      {values.id ? <input type="hidden" name="roomTypeId" value={values.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`rt-name-${key}`} label={t("typeName")} hint={t("typeNameHint")}>
          <Input name="name" required maxLength={60} defaultValue={values.name} />
        </Field>
        <Field id={`rt-minutes-${key}`} label={t("minutes")} optionalLabel={t("optional")}>
          <Input
            name="minutes"
            type="number"
            inputMode="numeric"
            min={1}
            max={480}
            defaultValue={values.standard_minutes ?? ""}
          />
        </Field>
      </div>
      {templates ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={`rt-clean-${key}`} label={t("cleanChecklist")} hint={t("checklistHint")}>
            <Select name="cleanTemplateId" defaultValue={values.clean_template_id ?? ""}>
              <option value="">{t("noChecklist")}</option>
              {templates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`rt-inspect-${key}`} label={t("inspectChecklist")}>
            <Select name="inspectTemplateId" defaultValue={values.inspect_template_id ?? ""}>
              <option value="">{t("noChecklist")}</option>
              {templates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">{t("checklistsOff")}</p>
      )}
      <SubmitButton size="md" className="self-start">
        {values.id ? t("saveType") : t("addType")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Add one or several rooms of one type: "101-112, Garden Suite". */
export async function AddRoomsForm({
  orgSlug,
  locationId,
  types,
  departments,
}: {
  orgSlug: string;
  locationId: string;
  types: Option[];
  departments: Option[];
}) {
  const t = await getTranslations("housekeeping.setup");
  return (
    <ActionForm action={addRooms}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <Field id="hk-add-numbers" label={t("numbers")} hint={t("numbersHint")}>
        <Textarea name="numbers" rows={2} required maxLength={4000} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="hk-add-type" label={t("roomType")}>
          <Select name="roomTypeId" required defaultValue={types[0]?.id ?? ""}>
            {types.map((ty) => (
              <option key={ty.id} value={ty.id}>
                {ty.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="hk-add-dept" label={t("department")} hint={t("departmentHint")}>
          <Select name="departmentId" defaultValue="">
            <option value="">{t("noDepartment")}</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="hk-add-floor" label={t("floor")} optionalLabel={t("optional")}>
          <Input name="floor" maxLength={40} />
        </Field>
        <Field id="hk-add-zone" label={t("zone")} optionalLabel={t("optional")}>
          <Input name="zone" maxLength={40} />
        </Field>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("addRooms")}
      </SubmitButton>
    </ActionForm>
  );
}

export type RoomValues = {
  id: string;
  room_type_id: string;
  number: string;
  floor: string | null;
  zone: string | null;
  department_id: string | null;
};

/** Change one room. */
export async function RoomForm({
  orgSlug,
  values,
  types,
  departments,
}: {
  orgSlug: string;
  values: RoomValues;
  types: Option[];
  departments: Option[];
}) {
  const t = await getTranslations("housekeeping.setup");
  return (
    <ActionForm action={saveRoom}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="roomId" value={values.id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="hk-room-number" label={t("number")}>
          <Input name="number" required maxLength={20} defaultValue={values.number} />
        </Field>
        <Field id="hk-room-type" label={t("roomType")}>
          <Select name="roomTypeId" required defaultValue={values.room_type_id}>
            {types.map((ty) => (
              <option key={ty.id} value={ty.id}>
                {ty.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="hk-room-floor" label={t("floor")} optionalLabel={t("optional")}>
          <Input name="floor" maxLength={40} defaultValue={values.floor ?? ""} />
        </Field>
        <Field id="hk-room-zone" label={t("zone")} optionalLabel={t("optional")}>
          <Input name="zone" maxLength={40} defaultValue={values.zone ?? ""} />
        </Field>
        <Field id="hk-room-dept" label={t("department")} hint={t("departmentHint")}>
          <Select name="departmentId" defaultValue={values.department_id ?? ""}>
            <option value="">{t("noDepartment")}</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("saveRoom")}
      </SubmitButton>
    </ActionForm>
  );
}

/** The property's housekeeping settings (owner questions 1, 2 and 4: reversible defaults). */
export async function SettingsForm({
  orgSlug,
  locationId,
  values,
}: {
  orgSlug: string;
  locationId: string;
  values: {
    inspectionRequired: boolean;
    occupancyByView: boolean;
    checkInTime: string;
    lostKeepDays: number;
  };
}) {
  const t = await getTranslations("housekeeping.setup");
  return (
    <ActionForm action={saveSettings}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="hk-set-inspect"
          label={t("inspectionRequired")}
          hint={t("inspectionRequiredHint")}
        >
          <Select name="inspectionRequired" defaultValue={values.inspectionRequired ? "1" : "0"}>
            <option value="1">{t("inspectionYes")}</option>
            <option value="0">{t("inspectionNo")}</option>
          </Select>
        </Field>
        <Field id="hk-set-occupancy" label={t("occupancyBy")} hint={t("occupancyByHint")}>
          <Select name="occupancyByView" defaultValue={values.occupancyByView ? "1" : "0"}>
            <option value="0">{t("occupancyManagers")}</option>
            <option value="1">{t("occupancyEveryone")}</option>
          </Select>
        </Field>
        <Field id="hk-set-checkin" label={t("checkIn")} hint={t("checkInHint")}>
          <Input name="checkInTime" type="time" required defaultValue={values.checkInTime} />
        </Field>
        <Field id="hk-set-keep" label={t("keepDays")} hint={t("keepDaysHint")}>
          <Input
            name="lostKeepDays"
            type="number"
            inputMode="numeric"
            min={1}
            max={3650}
            required
            defaultValue={values.lostKeepDays}
          />
        </Field>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("saveSettings")}
      </SubmitButton>
    </ActionForm>
  );
}
