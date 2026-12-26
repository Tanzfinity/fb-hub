"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "@/components/ui/link";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { matchesSearch, searchWords } from "@/core/people-search";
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
};

/** Gives somebody who works at another property of the business a second workplace here. */
export function OtherPropertyForm({
  orgSlug,
  places,
  cancel,
}: {
  orgSlug: string;
  places: OtherPropertyPlace[];
  /** Closes the form: an ordinary link, so Back works too. */
  cancel: { href: string; label: string };
}) {
  const t = useTranslations("settings.people");
  const [placeId, setPlaceId] = useState(places[0]?.id ?? "");
  const [find, setFind] = useState("");
  const place = places.find((p) => p.id === placeId);
  if (!place) return null;
  const q = searchWords(find);
  const found = place.people.filter((p) => matchesSearch(q, [p.name]));

  return (
    <ActionForm action={addFromOtherProperty}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {places.length > 1 ? (
        <Field id="other-property-place" label={t("otherProperty.place")}>
          <Select
            name="locationId"
            value={placeId}
            onChange={(e) => setPlaceId(e.currentTarget.value)}
          >
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <input type="hidden" name="locationId" value={place.id} />
      )}
      {place.people.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("otherProperty.nobody")}</p>
      ) : (
        <>
          <Field id="other-property-find" label={t("otherProperty.find")}>
            <Input
              type="search"
              autoComplete="off"
              value={find}
              onChange={(e) => setFind(e.currentTarget.value)}
            />
          </Field>
          <fieldset className="flex flex-col">
            <legend className="mb-1 text-sm font-semibold">{t("otherProperty.who")}</legend>
            <div className="max-h-80 overflow-y-auto">
              {found.map((p) => (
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
            <p role="status" className="text-muted-foreground text-sm">
              {found.length === 0 ? t("otherProperty.notFound") : null}
            </p>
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
  );
}
