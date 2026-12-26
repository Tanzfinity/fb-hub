"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { formatMonth } from "../months";
import { WHOLE_BUSINESS } from "../schemas";
import { areaChoices, isTypedPay, type SetupLine } from "../setup";

export type CostChoices = {
  /** Properties, and the whole business for someone who covers it. */
  places: { value: string; label: string }[];
  /** Only with two companies or more. */
  companies: { id: string; name: string }[];
  /** The cost lines this person can use. */
  lines: SetupLine[];
  /** Newest first. */
  months: string[];
};
const SECTIONS = ["stock", "wages", "direct", "shared", "property", "below"] as const;

/** Where a cost belongs: the property, the company, the line and the part of the business. */
export function CostPlaceFields({
  choices,
  place,
  company,
  line: savedLine,
  area,
  people,
}: {
  choices: CostChoices;
  place?: string;
  company?: string;
  line?: string;
  area?: string;
  people?: number | null;
}) {
  const t = useTranslations("finance.costs.form");
  const tf = useTranslations("finance");
  const [at, setAt] = useState(
    place ?? (choices.places.length === 1 ? choices.places[0].value : ""),
  );
  const [line, setLine] = useState(savedLine ?? "");
  const byArea = choices.lines.find((l) => l.key === line)?.by_area ?? false;
  // Company tax belongs to the company, never to a property.
  const lines = choices.lines.filter((l) => l.key !== "tax" || at === WHOLE_BUSINESS);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="cost-place" label={t("property")}>
          <Select
            name="locationId"
            required
            value={at}
            onChange={(e) => {
              setAt(e.target.value);
              if (line === "tax" && e.target.value !== WHOLE_BUSINESS) setLine("");
            }}
          >
            <option value="">{t("choose")}</option>
            {choices.places.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        {choices.companies.length > 1 ? (
          <Field id="cost-company" label={t("company")}>
            <Select name="companyId" defaultValue={company ?? ""}>
              <option value="">{t("companyDefault")}</option>
              {choices.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field id="cost-line" label={t("line")}>
          <Select name="line" required value={line} onChange={(e) => setLine(e.target.value)}>
            <option value="">{t("choose")}</option>
            {SECTIONS.map((section) => {
              const inside = lines.filter((l) => l.section === section);
              return inside.length ? (
                <optgroup key={section} label={tf(`sections.${section}`)}>
                  {inside.map((l) => (
                    <option key={l.key} value={l.key}>
                      {tf(`lines.${l.key}` as "lines.rent")}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </Select>
        </Field>
        {byArea ? (
          <Field id="cost-area" label={t("area")} hint={t("areaHint")}>
            <Select name="area" required defaultValue={area ?? ""}>
              <option value="">{t("choose")}</option>
              {areaChoices(true).map((a) => (
                <option key={a} value={a}>
                  {tf(`areas.${a}`)}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <input type="hidden" name="area" value="shared" />
        )}
        {isTypedPay(line) ? (
          <Field id="cost-people" label={t("people")} hint={t("peopleHint")}>
            <Input
              type="number"
              name="people"
              inputMode="numeric"
              min={1}
              max={100_000}
              defaultValue={people ?? ""}
            />
          </Field>
        ) : null}
      </div>
    </>
  );
}

export function MonthSelect({
  months,
  value,
  empty,
  ...props
}: {
  months: string[];
  value?: string | null;
  /** The words of the empty choice. */
  empty?: string;
} & Omit<React.ComponentProps<typeof Select>, "value" | "defaultValue">) {
  // A saved month outside the list stays a choice.
  const all = value && !months.includes(value) ? [...months, value].sort().reverse() : months;
  return (
    <Select {...props} defaultValue={value ?? ""}>
      {empty === undefined ? null : <option value="">{empty}</option>}
      {all.map((m) => (
        <option key={m} value={m}>
          {formatMonth(m)}
        </option>
      ))}
    </Select>
  );
}

export function PoundsInput(props: React.ComponentProps<typeof Input>) {
  return <Input inputMode="decimal" autoComplete="off" maxLength={20} {...props} />;
}
