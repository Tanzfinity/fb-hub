// Spa booking Phase 1 set-up forms (spa.manage): opening hours, closures, equipment, room
// capacity, booking settings, treatment prices and extras, packages. Every rule is checked
// again in the database functions; these forms only collect the values.
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import {
  deleteClosureAction,
  saveBookingSettingsAction,
  saveClosureAction,
  saveEquipmentAction,
  saveOpeningHoursAction,
  savePackageAction,
  saveRoomCapacityAction,
  saveTreatmentExtrasAction,
} from "../actions";
import type {
  SpaClosure,
  SpaEquipment,
  SpaHours,
  SpaPackage,
  SpaRoom,
  SpaTreatment,
} from "../data";
import { ROOM_KINDS } from "../schemas";

function Hidden({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

const hhmm = (t: string | undefined) => (t ? t.slice(0, 5) : "");
const pounds = (pence: number) => (pence / 100).toFixed(2);
const percent = (bp: number) => String(bp / 100);
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Opening hours, Monday to Sunday: up to two sessions a day; blank is closed. */
export async function OpeningHoursForm({
  orgSlug,
  locationId,
  hours,
}: {
  orgSlug: string;
  locationId: string;
  hours: SpaHours[];
}) {
  const t = await getTranslations("spa.setup");
  return (
    <ActionForm action={saveOpeningHoursAction}>
      <Hidden values={{ orgSlug, locationId }} />
      <div className="flex flex-col gap-3">
        {DAYS.map((d) => {
          const rows = hours.filter((h) => h.weekday === d);
          return (
            <fieldset key={d} className="grid grid-cols-2 gap-3 sm:grid-cols-[8rem_repeat(4,1fr)]">
              <legend className="col-span-2 text-sm font-semibold sm:col-span-1 sm:pt-8">
                {t(`days.${d}`)}
              </legend>
              {(["", "2"] as const).map((n, i) => (
                <div key={n} className="contents">
                  <Field id={`spa-h-o${n}-${d}`} label={i ? t("opens2") : t("opens")}>
                    <Input
                      type="time"
                      name={`opens${n}-${d}`}
                      defaultValue={hhmm(rows[i]?.opens)}
                    />
                  </Field>
                  <Field id={`spa-h-c${n}-${d}`} label={i ? t("closes2") : t("closes")}>
                    <Input
                      type="time"
                      name={`closes${n}-${d}`}
                      defaultValue={hhmm(rows[i]?.closes)}
                    />
                  </Field>
                </div>
              ))}
            </fieldset>
          );
        })}
      </div>
      <p className="text-muted-foreground text-sm">{t("hoursHint")}</p>
      <SubmitButton size="md" className="self-start">
        {t("saveHours")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function ClosureForm({
  orgSlug,
  locationId,
}: {
  orgSlug: string;
  locationId: string;
}) {
  const t = await getTranslations("spa.setup");
  return (
    <ActionForm action={saveClosureAction}>
      <Hidden values={{ orgSlug, locationId }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="spa-closure-date" label={t("closureDate")}>
          <Input type="date" name="date" required />
        </Field>
        <Field id="spa-closure-reason" label={t("closureReason")} optionalLabel={t("optional")}>
          <Input name="reason" maxLength={80} />
        </Field>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("addClosure")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function DeleteClosureButton({
  orgSlug,
  closure,
  label,
}: {
  orgSlug: string;
  closure: SpaClosure;
  label: string;
}) {
  const t = await getTranslations("spa.setup");
  return (
    <ActionForm action={deleteClosureAction} hideSuccess>
      <Hidden values={{ orgSlug, closureId: closure.id }} />
      <SubmitButton size="sm" variant="secondary" aria-label={t("removeClosure", { date: label })}>
        {t("remove")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function EquipmentForm({
  orgSlug,
  locationId,
  item,
}: {
  orgSlug: string;
  locationId: string;
  item: SpaEquipment | null;
}) {
  const t = await getTranslations("spa.setup");
  const key = item?.id ?? "new";
  return (
    <ActionForm action={saveEquipmentAction}>
      <Hidden values={{ orgSlug, locationId, ...(item ? { equipmentId: item.id } : {}) }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`spa-eq-name-${key}`} label={t("equipmentName")}>
          <Input name="name" required maxLength={60} defaultValue={item?.name ?? ""} />
        </Field>
        <Field id={`spa-eq-qty-${key}`} label={t("equipmentQuantity")}>
          <Input
            type="number"
            name="quantity"
            required
            min={1}
            max={50}
            defaultValue={item?.quantity ?? 1}
          />
        </Field>
      </div>
      {item ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="archived" defaultChecked={Boolean(item.archived_at)} />
          {t("archived")}
        </label>
      ) : null}
      <SubmitButton size="md" className="self-start">
        {item ? t("save") : t("addEquipment")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function RoomCapacityForm({ orgSlug, room }: { orgSlug: string; room: SpaRoom }) {
  const t = await getTranslations("spa.setup");
  return (
    <ActionForm action={saveRoomCapacityAction}>
      <Hidden values={{ orgSlug, roomId: room.id }} />
      {/* One width for every room, so the Save buttons line up whatever the label's length. */}
      <div className="flex w-full max-w-xs items-end gap-3">
        <div className="min-w-0 flex-1">
          <Field id={`spa-cap-${room.id}`} label={t("capacity", { name: room.name })}>
            <Input
              type="number"
              name="capacity"
              required
              min={1}
              max={20}
              defaultValue={room.capacity}
              className="w-24"
            />
          </Field>
        </div>
        <SubmitButton size="md" variant="secondary">
          {t("save")}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}

export async function BookingSettingsForm({
  orgSlug,
  locationId,
  turnover,
  retentionMonths,
}: {
  orgSlug: string;
  locationId: string;
  turnover: number;
  retentionMonths: number;
}) {
  const t = await getTranslations("spa.setup");
  return (
    <ActionForm action={saveBookingSettingsAction}>
      <Hidden values={{ orgSlug, locationId }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="spa-turnover" label={t("turnover")} hint={t("turnoverHint")}>
          <Input type="number" name="turnover" required min={0} max={60} defaultValue={turnover} />
        </Field>
        <Field id="spa-retention" label={t("guestRetention")} hint={t("guestRetentionHint")}>
          <Input
            type="number"
            name="retentionMonths"
            required
            min={1}
            max={84}
            defaultValue={retentionMonths}
          />
        </Field>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("save")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Price (incl. VAT), VAT rate, guests, room kinds, shared equipment and online flag. */
export async function TreatmentExtrasForm({
  orgSlug,
  treatment,
  equipment,
  links,
}: {
  orgSlug: string;
  treatment: SpaTreatment;
  equipment: SpaEquipment[];
  links: { treatment_id: string; equipment_id: string; units: number }[];
}) {
  const t = await getTranslations("spa.treatments");
  const ts = await getTranslations("spa.setup");
  const k = treatment.id;
  const mine = links.filter((l) => l.treatment_id === k);
  const live = equipment.filter((e) => !e.archived_at || mine.some((l) => l.equipment_id === e.id));
  const slots = [...mine, ...Array.from({ length: Math.max(0, 2 - mine.length) }, () => null)];
  return (
    <ActionForm action={saveTreatmentExtrasAction}>
      <Hidden values={{ orgSlug, treatmentId: k }} />
      <div className="grid gap-4 sm:grid-cols-4">
        <Field id={`spa-tx-price-${k}`} label={t("price")} hint={t("priceHint")}>
          <Input
            name="price"
            required
            inputMode="decimal"
            pattern="£?\d{1,5}(\.\d{1,2})?"
            defaultValue={pounds(treatment.price_pence)}
          />
        </Field>
        <Field id={`spa-tx-vat-${k}`} label={t("vat")}>
          <Input
            name="vat"
            required
            inputMode="decimal"
            defaultValue={percent(treatment.vat_rate_bp)}
          />
        </Field>
        <Field id={`spa-tx-guests-${k}`} label={t("guests")}>
          <Select name="guests" defaultValue={String(treatment.guests)}>
            <option value="1">{t("guestsOne")}</option>
            <option value="2">{t("guestsTwo")}</option>
          </Select>
        </Field>
        <Field id={`spa-tx-turn-${k}`} label={t("turnover")} optionalLabel={t("optional")}>
          <Input
            type="number"
            name="turnover"
            min={0}
            max={60}
            defaultValue={treatment.turnover_minutes ?? ""}
          />
        </Field>
        <Field id={`spa-tx-cat-${k}`} label={t("category")} optionalLabel={t("optional")}>
          <Input name="category" maxLength={40} defaultValue={treatment.category ?? ""} />
        </Field>
        <div className="sm:col-span-3">
          <Field
            id={`spa-tx-desc-${k}`}
            label={t("descriptionLabel")}
            optionalLabel={t("optional")}
          >
            <Textarea
              name="description"
              maxLength={500}
              rows={2}
              defaultValue={treatment.description ?? ""}
            />
          </Field>
        </div>
      </div>
      <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
        <legend className="mb-2 text-sm font-semibold">{t("roomKinds")}</legend>
        {ROOM_KINDS.map((rk) => (
          <label key={rk} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="roomKinds"
              value={rk}
              defaultChecked={treatment.room_kinds.includes(rk)}
            />
            {ts(`kinds.${rk}`)}
          </label>
        ))}
      </fieldset>
      {live.length ? (
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">{t("equipment")}</legend>
          {slots.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_6rem] gap-3">
              <Field id={`spa-tx-eq-${k}-${i}`} label={t("equipmentItem", { n: i + 1 })}>
                <Select name="equipmentId" defaultValue={l?.equipment_id ?? ""}>
                  <option value="">{t("none")}</option>
                  {live.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id={`spa-tx-units-${k}-${i}`} label={t("units")}>
                <Input
                  type="number"
                  name="equipmentUnits"
                  min={1}
                  max={5}
                  defaultValue={l?.units ?? 1}
                />
              </Field>
            </div>
          ))}
        </fieldset>
      ) : null}
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="needsTherapist" defaultChecked={treatment.needs_therapist} />
          {t("needsTherapist")}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="online" defaultChecked={treatment.online} />
          {t("online")}
        </label>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("saveExtras")}
      </SubmitButton>
    </ActionForm>
  );
}

/** A package: its own price and VAT, and 1–10 single-guest treatments in order. */
export async function PackageForm({
  orgSlug,
  locationId,
  pkg,
  treatments,
}: {
  orgSlug: string;
  locationId: string;
  pkg: SpaPackage | null;
  treatments: SpaTreatment[];
}) {
  const t = await getTranslations("spa.packages");
  const key = pkg?.id ?? "new";
  const choices = treatments.filter(
    (tr) => tr.guests === 1 && (!tr.archived_at || pkg?.items.includes(tr.id)),
  );
  const slots = Array.from({ length: Math.max(3, (pkg?.items.length ?? 0) + 1) }).slice(0, 10);
  return (
    <ActionForm action={savePackageAction}>
      <Hidden values={{ orgSlug, locationId, ...(pkg ? { packageId: pkg.id } : {}) }} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`spa-pk-name-${key}`} label={t("name")}>
          <Input name="name" required maxLength={80} defaultValue={pkg?.name ?? ""} />
        </Field>
        <Field id={`spa-pk-price-${key}`} label={t("price")} hint={t("priceHint")}>
          <Input
            name="price"
            required
            inputMode="decimal"
            pattern="£?\d{1,5}(\.\d{1,2})?"
            defaultValue={pkg ? pounds(pkg.price_pence) : ""}
          />
        </Field>
        <Field id={`spa-pk-vat-${key}`} label={t("vat")}>
          <Input
            name="vat"
            required
            inputMode="decimal"
            defaultValue={pkg ? percent(pkg.vat_rate_bp) : "20"}
          />
        </Field>
      </div>
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="mb-2 text-sm font-semibold">{t("items")}</legend>
        {slots.map((_, i) => (
          <Field key={i} id={`spa-pk-item-${key}-${i}`} label={t("item", { n: i + 1 })}>
            <Select name="items" defaultValue={pkg?.items[i] ?? ""}>
              <option value="">{t("none")}</option>
              {choices.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.name}
                </option>
              ))}
            </Select>
          </Field>
        ))}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id={`spa-pk-desc-${key}`}
          label={t("descriptionLabel")}
          optionalLabel={t("optional")}
        >
          <Textarea
            name="description"
            maxLength={500}
            rows={2}
            defaultValue={pkg?.description ?? ""}
          />
        </Field>
        <Field id={`spa-pk-inc-${key}`} label={t("inclusions")} optionalLabel={t("optional")}>
          <Textarea
            name="inclusions"
            maxLength={500}
            rows={2}
            defaultValue={pkg?.inclusions ?? ""}
          />
        </Field>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="online" defaultChecked={pkg?.online ?? false} />
          {t("online")}
        </label>
        {pkg ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="archived" defaultChecked={Boolean(pkg.archived_at)} />
            {t("archived")}
          </label>
        ) : null}
      </div>
      <SubmitButton size="md" className="self-start">
        {pkg ? t("save") : t("add")}
      </SubmitButton>
    </ActionForm>
  );
}
