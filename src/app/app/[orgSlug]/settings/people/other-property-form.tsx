"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "@/components/ui/link";
import { Field, Select } from "@/components/ui/form-controls";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { addFromOtherProperty } from "../actions";
import { DepartmentPicker, type PickerDepartment } from "./department-picker";

export type OtherPropertyPlace = {
  id: string;
  name: string;
  /** Whether the manager runs the whole property, or only the departments listed. */
  whole: boolean;
  departments: PickerDepartment[];
  /** Who can be added there: name, job and where they work now, nothing else. */
  people: { id: string; name: string; job: string; properties: string }[];
  /** There are more than the ones listed. */
  more: boolean;
};

/** Gives somebody who works at another property of the business a second workplace here. */
export function OtherPropertyForm({
  orgSlug,
  places,
  find,
  place: startPlace,
  cancel,
}: {
  orgSlug: string;
  places: OtherPropertyPlace[];
  /** The name searched for: in the address, because the database does the searching. */
  find: string;
  /** The property chosen before the search. */
  place: string;
  /** Closes the form: an ordinary link, so Back works too. */
  cancel: { href: string; label: string };
}) {
  const t = useTranslations("settings.people");
  const [placeId, setPlaceId] = useState(
    () => (places.find((p) => p.id === startPlace) ?? places[0])?.id ?? "",
  );
  const place = places.find((p) => p.id === placeId);
  if (!place) return null;

  return (
    <div className="flex flex-col gap-4">
      {places.length > 1 ? (
        <Field id="other-property-place" label={t("otherProperty.place")}>
          <Select value={placeId} onChange={(e) => setPlaceId(e.currentTarget.value)}>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {place.people.length || find ? (
        <form
          method="get"
          action={`${cancel.href}#other-property`}
          role="search"
          className="flex flex-wrap items-end gap-2"
        >
          <input type="hidden" name="new" value="other-property" />
          <input type="hidden" name="place" value={place.id} />
          <SearchField
            id="other-property-find"
            name="find"
            label={t("otherProperty.find")}
            defaultValue={find}
            maxLength={80}
            enterKeyHint="search"
            autoComplete="off"
            className="min-w-0 flex-1 basis-48"
          />
          <Button type="submit" variant="secondary">
            {t("otherProperty.search")}
          </Button>
        </form>
      ) : null}
      <ActionForm action={addFromOtherProperty}>
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="locationId" value={place.id} />
        {place.people.length === 0 ? (
          <p role="status" className="text-muted-foreground text-sm">
            {t(find ? "otherProperty.notFound" : "otherProperty.nobody")}
          </p>
        ) : (
          <>
            <fieldset className="flex flex-col">
              <legend className="mb-1 text-sm font-semibold">{t("otherProperty.who")}</legend>
              <div className="max-h-80 overflow-y-auto">
                {place.people.map((p) => (
                  <label
                    key={`${place.id}-${p.id}`}
                    className="inline-flex min-h-11 w-full items-center gap-3 py-1 text-sm"
                  >
                    <input
                      type="radio"
                      name="membershipId"
                      value={p.id}
                      required
                      className="size-4 shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium break-words">{p.name}</span>
                      <span className="text-muted-foreground block break-words">
                        {t("otherProperty.worksAt", { job: p.job, properties: p.properties })}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {place.more ? (
                <p role="status" className="text-muted-foreground mt-2 text-sm">
                  {t("otherProperty.more", { count: place.people.length })}
                </p>
              ) : null}
            </fieldset>
            <DepartmentPicker
              key={place.id}
              idPrefix="other-property-departments"
              wholeName={place.whole ? "whole" : undefined}
              deptName="departmentIds"
              primaryName="primaryDepartmentId"
              departments={place.departments}
            />
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {place.people.length > 0 ? <SubmitButton>{t("otherProperty.add")}</SubmitButton> : null}
          <Button asChild variant="secondary">
            <Link href={cancel.href}>{cancel.label}</Link>
          </Button>
        </div>
      </ActionForm>
    </div>
  );
}
