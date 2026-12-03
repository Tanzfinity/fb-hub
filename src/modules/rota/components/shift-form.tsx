import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { PersonDayPicker } from "./person-day-picker";
import { formatDate, isoToLondonLocal } from "@/core/time";
import { saveShift } from "../actions";
import type { RotaShift } from "../data";

/** Add a shift (or change one). Times are London local; an end before the start runs past midnight. */
export async function ShiftForm({
  orgSlug,
  locationId,
  days,
  people,
  departments,
  shift,
  defaultDate,
  status = {},
  requireDepartment = false,
}: {
  orgSlug: string;
  locationId: string;
  days: string[];
  people: { membershipId: string; name: string }[];
  departments: { id: string; name: string }[];
  shift?: RotaShift;
  defaultDate?: string;
  /** date → membershipId → note about that person on that day. */
  status?: Record<string, Record<string, string>>;
  /** Department managers must pick one of their departments (no property-wide shifts). */
  requireDepartment?: boolean;
}) {
  const t = await getTranslations("rota.form");
  const tw = await getTranslations("rota.weekdays");
  const start = shift ? isoToLondonLocal(shift.starts_at) : null;
  const end = shift ? isoToLondonLocal(shift.ends_at) : null;
  const date = start?.slice(0, 10) ?? defaultDate ?? days[0];
  const dayOptions = days.includes(date) ? days : [date, ...days];
  const dow = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

  return (
    <ActionForm action={saveShift} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      {shift ? <input type="hidden" name="shiftId" value={shift.id} /> : null}
      <PersonDayPicker
        people={people}
        days={dayOptions.map((d) => ({
          value: d,
          label: `${tw(String(dow(d)))} ${formatDate(d)}`,
        }))}
        defaultPerson={shift?.membership_id ?? ""}
        defaultDate={date}
        status={status}
        labels={{ person: t("person"), day: t("day"), openShift: t("openShift") }}
      />
      <div className="flex flex-col gap-2">
        <Label htmlFor="shift-start">{t("start")}</Label>
        <Input
          id="shift-start"
          name="start"
          type="time"
          required
          defaultValue={start?.slice(11, 16) ?? "09:00"}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="shift-end">{t("end")}</Label>
        <Input
          id="shift-end"
          name="end"
          type="time"
          required
          defaultValue={end?.slice(11, 16) ?? "17:00"}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="shift-break">{t("break")}</Label>
        <Input
          id="shift-break"
          name="breakMinutes"
          type="number"
          min={0}
          max={180}
          step={5}
          defaultValue={shift?.break_minutes ?? 30}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="shift-break-start">{t("breakStart")}</Label>
        <Input
          id="shift-break-start"
          name="breakStart"
          type="time"
          defaultValue={shift?.break_start?.slice(0, 5) ?? ""}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="shift-department">{t("department")}</Label>
        <Select
          id="shift-department"
          name="departmentId"
          required={requireDepartment}
          defaultValue={
            shift?.department_id ?? (requireDepartment ? (departments[0]?.id ?? "") : "")
          }
        >
          {requireDepartment ? null : <option value="">{t("anyDepartment")}</option>}
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor="shift-role">{t("roleLabel")}</Label>
        <Input
          id="shift-role"
          name="roleLabel"
          maxLength={60}
          placeholder={t("roleLabelHint")}
          defaultValue={shift?.role_label ?? ""}
        />
      </div>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor="shift-notes">{t("notes")}</Label>
        <Input id="shift-notes" name="notes" maxLength={300} defaultValue={shift?.notes ?? ""} />
      </div>
      <CheckboxTile
        name="isTraining"
        value="on"
        label={t("training")}
        hint={t("trainingHint")}
        defaultChecked={shift?.is_training ?? false}
        className="sm:col-span-2"
      />
      {shift ? null : (
        <div className="flex flex-col gap-2">
          <Label htmlFor="shift-repeat">{t("repeat")}</Label>
          <Select id="shift-repeat" name="repeatWeeks" defaultValue="0">
            {[0, 1, 2, 3, 4, 6, 8, 12].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? t("repeatNone") : t("repeatWeeks", { n })}
              </option>
            ))}
          </Select>
        </div>
      )}
      <p className="text-muted-foreground text-sm sm:col-span-2 lg:col-span-4">
        {t("overnightHint")}
      </p>
      <SubmitButton className="sm:col-span-2 sm:justify-self-start">
        {shift ? t("save") : t("add")}
      </SubmitButton>
    </ActionForm>
  );
}
