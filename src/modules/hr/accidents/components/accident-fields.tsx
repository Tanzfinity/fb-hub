"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import type { Accident } from "../shared";
import { INJURY_KINDS } from "../shared";

const TICK = "flex min-h-11 cursor-pointer items-center gap-3";
const BOX = "accent-primary size-5 shrink-0";

/** The questions of an accident record (RIDDOR 2013, Sch. 1), for a new record and for a correction. */
export function AccidentFields({
  colleagues,
  record,
  today,
}: {
  colleagues: { userId: string; name: string; role: string }[];
  record?: Accident;
  today: string;
}) {
  const t = useTranslations("hr.accidents");
  const [person, setPerson] = useState("");
  const chosen = colleagues.find((c) => c.userId === person);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="acc-on" label={t("fields.on")}>
          <Input
            type="date"
            name="happened_on"
            required
            max={today}
            defaultValue={record?.happened_on ?? today}
          />
        </Field>
        <Field id="acc-at" label={t("fields.at")}>
          <Input
            type="time"
            name="happened_at"
            required
            defaultValue={record?.happened_at.slice(0, 5)}
          />
        </Field>
      </div>
      <Field id="acc-place" label={t("fields.place")} hint={t("fields.placeHint")}>
        <Input name="place" required minLength={2} maxLength={200} defaultValue={record?.place} />
      </Field>
      <fieldset>
        <legend className="mb-1 text-[13px] font-semibold">{t("fields.atWork")}</legend>
        <div className="flex flex-wrap gap-x-8">
          {(["yes", "no"] as const).map((v) => (
            <label key={v} className={TICK}>
              <input
                type="radio"
                name="at_work"
                value={v}
                required
                defaultChecked={record ? record.at_work === (v === "yes") : undefined}
                className={BOX}
              />
              {t(`fields.atWorkAnswers.${v}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="acc-person" label={t("fields.person")}>
          <Select name="person" value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">
              {record ? t("fields.same", { name: record.person_name }) : t("fields.notListed")}
            </option>
            {colleagues.map((c) => (
              <option key={c.userId} value={c.userId}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        {person ? null : (
          <Field id="acc-name" label={record ? t("fields.newName") : t("fields.name")}>
            <Input
              name="name"
              required={!record}
              minLength={2}
              maxLength={120}
              autoComplete="off"
            />
          </Field>
        )}
        <Field id="acc-job" label={t("fields.job")} hint={t("fields.jobHint")}>
          <Input
            key={person}
            name="person_job"
            required
            minLength={2}
            maxLength={120}
            defaultValue={chosen?.role ?? record?.person_job}
          />
        </Field>
      </div>
      <Field id="acc-what" label={t("fields.what")}>
        <Textarea
          name="what_happened"
          rows={3}
          required
          minLength={2}
          maxLength={4000}
          defaultValue={record?.what_happened}
        />
      </Field>
      <Field id="acc-injury" label={t("fields.injury")}>
        <Textarea
          name="injury"
          rows={2}
          required
          minLength={2}
          maxLength={2000}
          defaultValue={record?.injury}
        />
      </Field>
      <fieldset>
        <legend className="mb-1 text-[13px] font-semibold">{t("fields.kinds")}</legend>
        <div className="grid gap-x-6 sm:grid-cols-2">
          {INJURY_KINDS.map((k) => (
            <label key={k} className={TICK}>
              <input
                type="checkbox"
                name="injury_kinds"
                value={k}
                defaultChecked={record?.injury_kinds.includes(k)}
                className={BOX}
              />
              {t(`kinds.${k}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <label className={TICK}>
        <input
          type="checkbox"
          name="to_hospital"
          defaultChecked={record?.to_hospital}
          className={BOX}
        />
        {t("fields.hospital")}
      </label>
      <Field id="acc-aid" label={t("fields.firstAid")} optionalLabel={t("fields.optional")}>
        <Input name="first_aid" maxLength={1000} defaultValue={record?.first_aid ?? ""} />
      </Field>
    </>
  );
}
