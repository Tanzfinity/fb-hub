"use client";

import { useTranslations } from "next-intl";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { ASSET_CATEGORIES } from "../constants";

export type AssetValues = {
  id?: string;
  location_id?: string;
  name?: string;
  category?: string;
  make?: string | null;
  model?: string | null;
  serial_number?: string | null;
  location_detail?: string | null;
  purchased_on?: string | null;
  warranty_until?: string | null;
  service_interval_months?: number | null;
  last_serviced_on?: string | null;
  contractor_name?: string | null;
  contractor_phone?: string | null;
  contractor_email?: string | null;
  notes?: string | null;
};

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-muted-foreground text-sm">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** The equipment fields, shared by "Add equipment" and the edit form. */
export function AssetFields({
  values = {},
  locations,
  defaultLocationId,
}: {
  values?: AssetValues;
  /** Shown only when adding: equipment cannot move between properties. */
  locations?: { id: string; name: string }[];
  defaultLocationId?: string | null;
}) {
  const t = useTranslations("maintenance.register.fields");
  const tc = useTranslations("maintenance.categories");
  const v = values;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {v.id ? <input type="hidden" name="assetId" value={v.id} /> : null}
      {locations ? (
        <Field id="asset-location" label={t("location")}>
          <Select
            id="asset-location"
            name="locationId"
            defaultValue={defaultLocationId ?? locations[0]?.id}
            required
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <input type="hidden" name="locationId" value={v.location_id} />
      )}
      <Field id="asset-name" label={t("name")}>
        <Input
          id="asset-name"
          name="name"
          required
          minLength={2}
          maxLength={80}
          defaultValue={v.name}
        />
      </Field>
      <Field id="asset-category" label={t("category")}>
        <Select id="asset-category" name="category" defaultValue={v.category ?? "kitchen"}>
          {ASSET_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {tc(c)}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="asset-detail" label={t("locationDetail")} hint={t("locationDetailHint")}>
        <Input
          id="asset-detail"
          name="locationDetail"
          maxLength={80}
          defaultValue={v.location_detail ?? ""}
          aria-describedby="asset-detail-hint"
        />
      </Field>
      <Field id="asset-make" label={t("make")}>
        <Input id="asset-make" name="make" maxLength={80} defaultValue={v.make ?? ""} />
      </Field>
      <Field id="asset-model" label={t("model")}>
        <Input id="asset-model" name="model" maxLength={80} defaultValue={v.model ?? ""} />
      </Field>
      <Field id="asset-serial" label={t("serialNumber")}>
        <Input
          id="asset-serial"
          name="serialNumber"
          maxLength={80}
          defaultValue={v.serial_number ?? ""}
        />
      </Field>
      <Field id="asset-bought" label={t("purchasedOn")}>
        <Input
          id="asset-bought"
          name="purchasedOn"
          type="date"
          defaultValue={v.purchased_on ?? ""}
        />
      </Field>
      <Field id="asset-warranty" label={t("warrantyUntil")}>
        <Input
          id="asset-warranty"
          name="warrantyUntil"
          type="date"
          defaultValue={v.warranty_until ?? ""}
        />
      </Field>
      <Field id="asset-interval" label={t("serviceInterval")} hint={t("serviceIntervalHint")}>
        <Input
          id="asset-interval"
          name="serviceIntervalMonths"
          type="number"
          min={1}
          max={60}
          inputMode="numeric"
          defaultValue={v.service_interval_months ?? ""}
          aria-describedby="asset-interval-hint"
        />
      </Field>
      <Field id="asset-last" label={t("lastServicedOn")}>
        <Input
          id="asset-last"
          name="lastServicedOn"
          type="date"
          defaultValue={v.last_serviced_on ?? ""}
        />
      </Field>
      <Field id="asset-contractor" label={t("contractorName")}>
        <Input
          id="asset-contractor"
          name="contractorName"
          maxLength={120}
          defaultValue={v.contractor_name ?? ""}
        />
      </Field>
      <Field id="asset-phone" label={t("contractorPhone")}>
        <Input
          id="asset-phone"
          name="contractorPhone"
          type="tel"
          maxLength={40}
          defaultValue={v.contractor_phone ?? ""}
        />
      </Field>
      <Field id="asset-email" label={t("contractorEmail")}>
        <Input
          id="asset-email"
          name="contractorEmail"
          type="email"
          maxLength={160}
          defaultValue={v.contractor_email ?? ""}
        />
      </Field>
      <div className="sm:col-span-2">
        <Field id="asset-notes" label={t("notes")}>
          <Textarea
            id="asset-notes"
            name="notes"
            rows={3}
            maxLength={2000}
            defaultValue={v.notes ?? ""}
          />
        </Field>
      </div>
    </div>
  );
}
