"use client";

import { FormError } from "@/components/forms/form-error";
import { useKeptForm } from "@/components/forms/use-kept-form";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Field, Input, Label, Select } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/forms/submit-button";
import type { ActionResult } from "@/core/action-result";
import { saveChecklistTemplate } from "../actions";
import { CHECK_KINDS, CHECKLIST_CATEGORIES, FREQUENCIES } from "../schemas";

type Kind = (typeof CHECK_KINDS)[number];
type ItemDraft = {
  key: string;
  kind: Kind;
  label: string;
  required: boolean;
  min: string;
  max: string;
  unit: string;
  guidance: string;
  /** Added in this visit: its row starts open. */
  isNew?: boolean;
};

export type TemplateBuilderInitial = {
  templateId: string | null;
  /** When the template was last saved, as the page showed it: a save from an older page is refused. */
  seen: string | null;
  locationId: string | null;
  departmentId: string | null;
  name: string;
  description: string;
  category: (typeof CHECKLIST_CATEGORIES)[number];
  frequency: (typeof FREQUENCIES)[number];
  weekdays: number[];
  dueTime: string | null;
  items: Omit<ItemDraft, "key" | "isNew">[];
};

export type TemplateDepartment = {
  id: string;
  name: string;
  /** Null for a department that covers every property. */
  location_id: string | null;
  archived_at: string | null;
};

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
let counter = 0;
const newKey = () => `i${Date.now()}${counter++}`;

export function TemplateBuilder({
  orgSlug,
  initial,
  locations,
  allLocations,
  departments,
  versionNote,
}: {
  orgSlug: string;
  initial: TemplateBuilderInitial;
  locations: { id: string; name: string }[];
  /** May this person keep a checklist for every property? */
  allLocations: boolean;
  departments: TemplateDepartment[];
  versionNote?: string;
}) {
  const t = useTranslations("checklists.builder");
  const tc = useTranslations("checklists");
  const {
    state,
    formAction: action,
    formRef,
  } = useKeptForm<ActionResult>(saveChecklistTemplate, {});
  // The page may be refreshed underneath: this stays with the fields as they were filled in.
  const [seen] = useState(initial.seen);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [category, setCategory] = useState(initial.category);
  const [frequency, setFrequency] = useState(initial.frequency);
  const [weekdays, setWeekdays] = useState<number[]>(initial.weekdays);
  const [dueTime, setDueTime] = useState(initial.dueTime ?? "");
  const [locationId, setLocationId] = useState(
    initial.locationId ?? (allLocations ? "" : (locations[0]?.id ?? "")),
  );
  // A checklist for every property can only use a department that covers every property. A choice
  // that does not fit the property (any more) becomes "No department".
  const departmentChoices = departments.filter(
    (d) => !d.location_id || d.location_id === locationId,
  );
  const [chosenDepartment, setDepartmentId] = useState(initial.departmentId ?? "");
  const departmentId = departmentChoices.some((d) => d.id === chosenDepartment)
    ? chosenDepartment
    : "";
  const [items, setItems] = useState<ItemDraft[]>(
    initial.items.length
      ? initial.items.map((i) => ({ ...i, key: newKey() }))
      : [
          {
            key: newKey(),
            kind: "check",
            label: "",
            required: true,
            min: "",
            max: "",
            unit: "",
            guidance: "",
            isNew: true,
          },
        ],
  );

  const update = (key: string, patch: Partial<ItemDraft>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const move = (index: number, delta: number) =>
    setItems((list) => {
      const next = [...list];
      const target = index + delta;
      if (target < 0 || target >= next.length) return list;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  const add = (kind: Kind) =>
    setItems((list) => [
      ...list,
      {
        key: newKey(),
        kind,
        label: "",
        required: true,
        min: kind === "temperature" ? "0" : "",
        max: kind === "temperature" ? "5" : "",
        unit: kind === "temperature" ? "°C" : "",
        guidance: "",
        isNew: true,
      },
    ]);

  const payload = JSON.stringify({
    templateId: initial.templateId,
    seen,
    locationId: locationId || null,
    departmentId: departmentId || null,
    name,
    description,
    category,
    frequency,
    weekdays: frequency === "weekly" ? weekdays : [1, 2, 3, 4, 5, 6, 7],
    dueTime: frequency === "on_demand" || !dueTime ? null : dueTime,
    items: items.map(({ kind, label, required, min, max, unit, guidance }) => ({
      kind,
      label,
      required,
      min,
      max,
      unit,
      guidance,
    })),
  });

  return (
    <form
      ref={formRef}
      action={action}
      className="flex flex-col gap-6"
      // A required box inside a closed row would stop the save without a word, so open its row.
      onInvalidCapture={(e) => (e.target as Element).closest("details")?.setAttribute("open", "")}
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="payload" value={payload} />
      {state.status === "error" && state.message ? (
        <FormError key={state.at}>{state.message}</FormError>
      ) : null}
      {versionNote ? <Alert tone="info">{versionNote}</Alert> : null}

      <TintBox heading="h2" title={t("detailsTitle")} tone="peach">
        <BoxBody className="grid sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="tpl-name" label={t("name")}>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={120}
                placeholder={t("namePlaceholder")}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field id="tpl-description" label={t("description")} optionalLabel={tc("optional")}>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={500}
              />
            </Field>
          </div>
          <Field id="tpl-category" label={t("category")}>
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
            >
              {CHECKLIST_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {tc(`categories.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="tpl-location" label={t("location")}>
            <Select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              {allLocations ? <option value="">{t("allLocations")}</option> : null}
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id="tpl-department"
            label={t("department")}
            optionalLabel={tc("optional")}
            hint={t("departmentHint")}
          >
            <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">{t("noDepartment")}</option>
              {departmentChoices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.archived_at ? t("departmentArchived", { name: d.name }) : d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="tpl-frequency" label={t("frequency")}>
            <Select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as typeof frequency)}
            >
              {FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {tc(`frequencies.${f}`)}
                </option>
              ))}
            </Select>
          </Field>
          {frequency !== "on_demand" ? (
            <Field id="tpl-due" label={t("dueTime")} hint={t("dueTimeHint")}>
              <Input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} />
            </Field>
          ) : null}
          {frequency === "weekly" ? (
            <fieldset className="flex flex-col gap-2 sm:col-span-2">
              <legend className="mb-1 text-sm font-medium">{t("weekdays")}</legend>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((d) => {
                  const on = weekdays.includes(d);
                  return (
                    <button
                      type="button"
                      key={d}
                      aria-pressed={on}
                      onClick={() =>
                        setWeekdays((w) => (on ? w.filter((x) => x !== d) : [...w, d].sort()))
                      }
                      className="border-input hover:bg-surface-muted aria-pressed:bg-tint aria-pressed:text-tint-foreground aria-pressed:border-primary h-11 min-w-14 rounded-(--radius-button) border px-4 font-medium aria-pressed:font-bold"
                    >
                      {tc(`weekdaysShort.${d}`)}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
        </BoxBody>
      </TintBox>

      <TintBox
        heading="h2"
        title={t("checksTitle")}
        count={items.length}
        tone="mauve"
        description={t("checksDescription")}
      >
        <OpenRows>
          {items.map((item, index) => (
            <OpenRow
              key={item.key}
              open={item.isNew}
              title={`${index + 1}. ${item.label || t("checkNumber", { number: index + 1 })}`}
              meta={[tc(`kinds.${item.kind}`), item.required ? t("required") : tc("optional")].join(
                " · ",
              )}
            >
              <div className="flex flex-col gap-3">
                <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
                  <Field id={`${item.key}-label`} label={t("checkLabel")}>
                    <Input
                      value={item.label}
                      onChange={(e) => update(item.key, { label: e.target.value })}
                      maxLength={200}
                      required
                      placeholder={t(`placeholders.${item.kind}`)}
                    />
                  </Field>
                  <Field id={`${item.key}-kind`} label={t("checkType")}>
                    <Select
                      value={item.kind}
                      onChange={(e) => update(item.key, { kind: e.target.value as Kind })}
                    >
                      {CHECK_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {tc(`kinds.${k}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                {item.kind === "temperature" || item.kind === "number" ? (
                  <div className="grid grid-cols-3 gap-3">
                    <Field id={`${item.key}-min`} label={t("min")}>
                      <Input
                        inputMode="decimal"
                        value={item.min}
                        onChange={(e) => update(item.key, { min: e.target.value })}
                      />
                    </Field>
                    <Field id={`${item.key}-max`} label={t("max")}>
                      <Input
                        inputMode="decimal"
                        value={item.max}
                        onChange={(e) => update(item.key, { max: e.target.value })}
                      />
                    </Field>
                    <Field id={`${item.key}-unit`} label={t("unit")}>
                      <Input
                        value={item.unit}
                        maxLength={10}
                        onChange={(e) => update(item.key, { unit: e.target.value })}
                      />
                    </Field>
                  </div>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                  <Field
                    id={`${item.key}-guidance`}
                    label={t("guidance")}
                    optionalLabel={tc("optional")}
                  >
                    <Input
                      value={item.guidance}
                      maxLength={500}
                      onChange={(e) => update(item.key, { guidance: e.target.value })}
                    />
                  </Field>
                  <Label className="flex h-12 items-center gap-2">
                    <input
                      data-controlled={item.required}
                      type="checkbox"
                      checked={item.required}
                      onChange={(e) => update(item.key, { required: e.target.checked })}
                      className="accent-primary size-5"
                    />
                    {t("required")}
                  </Label>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                  >
                    {t("moveUp")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => move(index, 1)}
                    disabled={index === items.length - 1}
                  >
                    {t("moveDown")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}
                    disabled={items.length === 1}
                  >
                    {t("remove")}
                  </Button>
                </div>
              </div>
            </OpenRow>
          ))}
        </OpenRows>
        <BoxBody>
          <div role="group" aria-labelledby="tpl-add" className="flex flex-wrap items-center gap-2">
            <span id="tpl-add" className="font-semibold">
              {t("add")}
            </span>
            {CHECK_KINDS.map((k) => (
              <Button key={k} type="button" variant="secondary" onClick={() => add(k)}>
                {tc(`kinds.${k}`)}
              </Button>
            ))}
          </div>
        </BoxBody>
      </TintBox>

      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </form>
  );
}
