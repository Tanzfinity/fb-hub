"use client";

import { useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Check } from "lucide-react";
import { Alert } from "@/components/ui/feedback";
import { useKeep } from "@/components/forms/use-keep";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { saveTemplate } from "../actions";
import {
  AUDIT_CATEGORIES,
  AUDIT_FREQUENCIES,
  MAX_QUESTIONS,
  type AuditCategory,
  type AuditFrequency,
  type QuestionDraft,
} from "../constants";

/** `isNew`: opened for the first answer; what is typed later must not close it. */
type Row = QuestionDraft & { key: string; isNew?: boolean };

export type TemplateDraft = {
  templateId: string | null;
  /** When the template was last saved, as the page showed it: a save from an older page is refused. */
  seen: string | null;
  locationId: string | null;
  name: string;
  description: string;
  category: AuditCategory;
  passMark: number;
  frequency: AuditFrequency;
  questions: QuestionDraft[];
};

/** Managers write the template: details, then questions grouped by section. */
export function TemplateEditor({
  orgSlug,
  initial,
  locations,
  canAllProperties,
}: {
  orgSlug: string;
  initial: TemplateDraft;
  locations: { id: string; name: string }[];
  canAllProperties: boolean;
}) {
  const t = useTranslations("audits.templates");
  const keep = useKeep();
  const ta = useTranslations("audits");
  // The page may be refreshed underneath: this stays with the fields as they were filled in.
  const [seen] = useState(initial.seen);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [category, setCategory] = useState<AuditCategory>(initial.category);
  const [frequency, setFrequency] = useState<AuditFrequency>(initial.frequency);
  const [passMark, setPassMark] = useState(String(initial.passMark));
  const [locationId, setLocationId] = useState(
    initial.locationId ?? (canAllProperties ? "" : (locations[0]?.id ?? "")),
  );
  // Keys must match between the server render and hydration, so they are
  // counters rather than random values.
  const nextKey = useRef(initial.questions.length);
  const [rows, setRows] = useState<Row[]>(() =>
    initial.questions.map((q, i) => ({ ...q, key: `q${i}`, isNew: !q.label })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  const update = (key: string, value: Partial<QuestionDraft>) =>
    setRows((r) => r.map((row) => (row.key === key ? { ...row, ...value } : row)));
  const move = (index: number, by: number) =>
    setRows((r) => {
      const next = [...r];
      const [row] = next.splice(index, 1);
      next.splice(index + by, 0, row);
      return next;
    });
  const add = () =>
    setRows((r) => [
      ...r,
      {
        key: `q${nextKey.current++}`,
        isNew: true,
        section: r[r.length - 1]?.section ?? t("defaultSection"),
        label: "",
        guidance: null,
        weight: 1,
        critical: false,
        photo_on_fail: false,
      },
    ]);

  function save() {
    setError(null);
    startSave(async () => {
      const result = await keep(() =>
        saveTemplate({
          orgSlug,
          templateId: initial.templateId,
          seen,
          locationId: locationId || null,
          name,
          description,
          category,
          passMark: Number(passMark),
          frequency,
          questions: rows.map((q) => ({
            section: q.section,
            label: q.label,
            guidance: q.guidance?.trim() || null,
            weight: q.weight,
            critical: q.critical,
            photo_on_fail: q.photo_on_fail,
          })),
        }),
      );
      if (result?.status === "error") setError(result.message ?? null);
    });
  }

  const totalWeight = rows.reduce((sum, r) => sum + (Number(r.weight) || 0), 0);

  return (
    <form
      className="flex flex-col gap-6"
      // A field to fix may be in a closed row: open it, so the browser can go to it and say why.
      onInvalidCapture={(e) => {
        const row = (e.target as HTMLElement).closest("details");
        if (row) row.open = true;
      }}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <TintBox heading="h2" tone="peach" title={t("detailsTitle")}>
        <BoxBody>
          <div className="flex flex-col gap-2">
            <Label htmlFor="tpl-name">{t("name")}</Label>
            <Input
              id="tpl-name"
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="tpl-description">
              {t("description")}
              <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
            </Label>
            <Textarea
              id="tpl-description"
              rows={2}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="tpl-category">{t("category")}</Label>
              <Select
                id="tpl-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as AuditCategory)}
              >
                {AUDIT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {ta(`categories.${c}`)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="tpl-location">{t("property")}</Label>
              <Select
                id="tpl-location"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
              >
                {canAllProperties || !locationId ? (
                  <option value="" disabled={!canAllProperties}>
                    {t("allProperties")}
                  </option>
                ) : null}
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="tpl-frequency">{t("frequency")}</Label>
              <Select
                id="tpl-frequency"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as AuditFrequency)}
                aria-describedby="tpl-frequency-hint"
              >
                {AUDIT_FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {ta(`frequencies.${f}`)}
                  </option>
                ))}
              </Select>
              <p id="tpl-frequency-hint" className="text-muted-foreground text-xs">
                {t("frequencyHint")}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="tpl-pass">{t("passMark")}</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="tpl-pass"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100}
                  required
                  className="w-28"
                  value={passMark}
                  onChange={(e) => setPassMark(e.target.value)}
                  aria-describedby="tpl-pass-hint"
                />
                <span aria-hidden>%</span>
              </div>
              <p id="tpl-pass-hint" className="text-muted-foreground text-xs">
                {t("passMarkHint")}
              </p>
            </div>
          </div>
        </BoxBody>
      </TintBox>

      <TintBox
        heading="h2"
        tone="mauve"
        title={t("questionsTitle")}
        description={t("questionsHint", { count: rows.length, weight: totalWeight })}
      >
        <OpenRows className="rounded-none">
          {rows.map((row, i) => (
            <OpenRow
              key={row.key}
              open={row.isNew || undefined}
              title={`${i + 1}. ${row.label || t("untitled")}`}
              meta={[
                row.section,
                ta("weight", { weight: row.weight }),
                row.critical ? t("critical") : null,
                row.photo_on_fail ? t("photoOnFail") : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <div className="flex flex-col gap-4">
                <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`q-section-${row.key}`}>{t("section")}</Label>
                    <Input
                      id={`q-section-${row.key}`}
                      required
                      maxLength={80}
                      value={row.section}
                      onChange={(e) => update(row.key, { section: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`q-weight-${row.key}`}>{t("weight")}</Label>
                    <Input
                      id={`q-weight-${row.key}`}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={10}
                      required
                      value={row.weight}
                      onChange={(e) => update(row.key, { weight: Number(e.target.value) })}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`q-label-${row.key}`}>{t("question")}</Label>
                  <Input
                    id={`q-label-${row.key}`}
                    required
                    minLength={2}
                    maxLength={300}
                    value={row.label}
                    onChange={(e) => update(row.key, { label: e.target.value })}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`q-guidance-${row.key}`}>
                    {t("guidance")}
                    <span className="text-muted-foreground ml-1 font-normal">
                      ({t("optional")})
                    </span>
                  </Label>
                  <Input
                    id={`q-guidance-${row.key}`}
                    maxLength={500}
                    value={row.guidance ?? ""}
                    onChange={(e) => update(row.key, { guidance: e.target.value })}
                  />
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Toggle
                    checked={row.critical}
                    onChange={(v) => update(row.key, { critical: v })}
                    label={t("critical")}
                    hint={t("criticalHint")}
                  />
                  <Toggle
                    checked={row.photo_on_fail}
                    onChange={(v) => update(row.key, { photo_on_fail: v })}
                    label={t("photoOnFail")}
                    hint={t("photoOnFailHint")}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                    aria-label={t("moveUp", { n: i + 1 })}
                  >
                    {t("moveUpShort")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={i === rows.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label={t("moveDown", { n: i + 1 })}
                  >
                    {t("moveDownShort")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={rows.length === 1}
                    onClick={() => setRows((r) => r.filter((x) => x.key !== row.key))}
                    aria-label={t("remove", { n: i + 1 })}
                  >
                    {t("removeShort")}
                  </Button>
                </div>
              </div>
            </OpenRow>
          ))}
        </OpenRows>
        <BoxBody>
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            disabled={rows.length >= MAX_QUESTIONS}
            onClick={add}
          >
            {t("addQuestion")}
          </Button>
        </BoxBody>
      </TintBox>

      {initial.templateId ? (
        <p className="text-muted-foreground text-sm">{t("versionHint")}</p>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button type="submit" size="lg" className="w-full sm:w-auto sm:self-start" disabled={saving}>
        {t("save")}
      </Button>
    </form>
  );
}

/** Controlled version of the checkbox tile used across forms. */
function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="group border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-12 cursor-pointer items-center gap-3 rounded-sm border-[1.5px] px-3 py-2 has-focus-visible:outline-2">
      <input
        data-controlled={checked}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span className="border-input peer-checked:border-primary peer-checked:bg-primary flex size-5 shrink-0 items-center justify-center rounded-[6px] border">
        <Check
          className="text-primary-foreground size-3.5 opacity-0 group-has-checked:opacity-100"
          aria-hidden
        />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-muted-foreground text-xs">{hint}</span>
      </span>
    </label>
  );
}
