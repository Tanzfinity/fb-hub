"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { ActionForm } from "@/components/forms/action-form";
import { SeenField } from "@/components/forms/seen-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { ExtraDetails } from "./extra-details";
import { SheetLinesEditor } from "./sheet-lines-editor";
import { applyTemplate, saveFieldValues, saveSheet } from "../actions";
import { MAX_SHEET_ROWS, type DietaryNeed, type SheetLine } from "../constants";
import { postedAnswers, type EventField } from "../fields";
import type { TemplateChoice } from "../data";
import {
  draftsToPayload,
  linesToDrafts,
  seenDietary,
  seenLines,
  toWhole,
  type LineDraft,
} from "../sheet-lines";

type DietaryDraft = {
  key: number;
  guest_label: string;
  guests: string;
  requirement: string;
  allergens: string[];
};

/**
 * Saves the lines and dietary needs, then the changed extra-detail answers (only when the form
 * has an extra details section: a business with no extra fields posts none).
 */
async function saveWorkingSheet(prev: ActionResult, fd: FormData): Promise<ActionResult> {
  const sheet = await saveSheet(prev, fd);
  if (sheet.status === "error" || !postedAnswers(fd)) return sheet;
  const details = await saveFieldValues(prev, fd);
  return details.status === "error" ? details : sheet;
}

/**
 * The working function sheet: extra details, timings, food, drinks, room, equipment and
 * staffing lines and the guests' dietary needs. Prices are shown (and edited) only for events
 * managers; sheet writers get no prices, and priced lines are locked for them. Saving keeps
 * a draft; the team only sees a version once an events manager issues it.
 */
export function SheetEditor({
  orgSlug,
  eventId,
  manager,
  lines: initialLines,
  dietary: initialDietary,
  allergenKeys,
  fields,
  answers,
  templates,
}: {
  orgSlug: string;
  eventId: string;
  manager: boolean;
  lines: SheetLine[];
  dietary: DietaryNeed[];
  allergenKeys: string[];
  fields: (EventField & { retired: boolean })[];
  answers: Record<string, string>;
  templates: TemplateChoice[];
}) {
  const [templateId, setTemplateId] = useState("");
  const [saveFirst, setSaveFirst] = useState(false);
  const t = useTranslations("events.sheet");
  const ta = useTranslations("allergens.names");
  const [nextKey, setNextKey] = useState(initialDietary.length + 1);
  const [lines, setLines] = useState<LineDraft[]>(() => linesToDrafts(initialLines));
  const [dietary, setDietary] = useState<DietaryDraft[]>(() =>
    initialDietary.map((d, i) => ({
      key: i + 1,
      guest_label: d.guest_label,
      guests: String(d.guests),
      requirement: d.requirement,
      allergens: d.allergens,
    })),
  );
  const [dirty, setDirty] = useState(false);

  const take = () => {
    setNextKey((k) => k + 1);
    return nextKey;
  };
  const changeDiet = (key: number, patch: Partial<DietaryDraft>) => {
    setDietary((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));
    setDirty(true);
  };

  const { payloadLines, payloadDietary, problems } = useMemo(() => {
    const found: string[] = [];
    const built = draftsToPayload(lines, { lockPriced: !manager });
    for (const p of built.problems) {
      const key =
        p.code === "quantity"
          ? "problemQuantity"
          : p.code === "price"
            ? "problemPrice"
            : "problemPricedDescription";
      found.push(t(key, { line: p.line }));
    }
    const pl = built.lines;
    const pd = dietary
      .filter((d) => d.guest_label.trim() !== "" || d.requirement.trim() !== "")
      .map((d) => {
        const guests = toWhole(d.guests) ?? 1;
        if (
          !d.guest_label.trim() ||
          d.requirement.trim().length < 2 ||
          Number.isNaN(guests) ||
          guests < 1
        )
          found.push(t("problemDietary", { label: d.guest_label || "—" }));
        return {
          guest_label: d.guest_label.trim(),
          guests: Number.isNaN(guests) ? 1 : guests,
          requirement: d.requirement.trim(),
          allergens: d.allergens,
        };
      });
    return { payloadLines: pl, payloadDietary: pd, problems: found };
  }, [lines, dietary, manager, t]);

  return (
    <div className="flex flex-col gap-6">
      {!manager ? <Alert tone="info">{t("writerNote")}</Alert> : null}
      {templates.length > 0 ? (
        <section aria-labelledby="sheet-template" className="flex flex-col gap-3">
          <h2 id="sheet-template" className="text-[17px] font-bold">
            {t("templateTitle")}
          </h2>
          <p className="text-muted-foreground text-sm">{t("templateHint")}</p>
          <ActionForm
            action={applyTemplate}
            onSuccess={() => setTemplateId("")}
            className="items-start gap-3"
          >
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="eventId" value={eventId} />
            <div className="flex w-full max-w-md flex-col gap-1">
              <Label htmlFor="apply-template">{t("templateChoose")}</Label>
              <Select
                id="apply-template"
                name="templateId"
                required
                value={templateId}
                onChange={(e) => {
                  setTemplateId(e.target.value);
                  setSaveFirst(false);
                }}
              >
                <option value="" disabled>
                  —
                </option>
                {templates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {t("templateOption", { name: c.name, count: c.line_count })}
                  </option>
                ))}
              </Select>
            </div>
            {saveFirst && dirty ? <Alert tone="warning">{t("templateSaveFirst")}</Alert> : null}
            <SubmitButton
              variant="secondary"
              onClick={(e) => {
                if (dirty) {
                  e.preventDefault();
                  setSaveFirst(true);
                }
              }}
            >
              {t("templateApply")}
            </SubmitButton>
          </ActionForm>
        </section>
      ) : null}
      <ActionForm
        action={saveWorkingSheet}
        onSuccess={() => {
          setDirty(false);
          setSaveFirst(false);
        }}
        className="gap-6"
      >
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="eventId" value={eventId} />
        <input type="hidden" name="lines" value={JSON.stringify(payloadLines)} />
        <input type="hidden" name="seen" value={JSON.stringify(initialLines.map((l) => l.id))} />
        <input type="hidden" name="dietary" value={JSON.stringify(payloadDietary)} />
        <SeenField name="linesSeen" value={seenLines(initialLines)} />
        <SeenField name="dietarySeen" value={seenDietary(initialDietary)} />

        {fields.length > 0 ? (
          <ExtraDetails boxed fields={fields} initial={answers} onChange={() => setDirty(true)} />
        ) : null}

        <TintBox
          heading="h2"
          tone="peach"
          title={t("linesTitle")}
          count={lines.length}
          description={t("linesHint")}
        >
          <BoxBody>
            <SheetLinesEditor
              lines={lines}
              showPrices={manager}
              lockPriced={!manager}
              onChange={(next) => {
                setLines(next);
                setDirty(true);
              }}
            />
          </BoxBody>
        </TintBox>

        <TintBox heading="h2" tone="mauve" title={t("dietaryTitle")} count={dietary.length}>
          <BoxBody>
            <Alert tone="warning">{t("dietaryWarning")}</Alert>
            <p className="text-muted-foreground text-sm">{t("dietaryHint")}</p>
            {dietary.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("noDietary")}</p>
            ) : (
              <ol className="divide-border flex flex-col divide-y">
                {dietary.map((d, i) => (
                  <li key={d.key} className="py-4 first:pt-0">
                    <fieldset className="grid gap-3 sm:grid-cols-12">
                      <legend className="sr-only">{t("dietaryLegend", { n: i + 1 })}</legend>
                      <div className="flex flex-col gap-1 sm:col-span-4">
                        <Label htmlFor={`d-label-${d.key}`}>{t("guestLabel")}</Label>
                        <Input
                          id={`d-label-${d.key}`}
                          value={d.guest_label}
                          maxLength={80}
                          placeholder={t("guestLabelPlaceholder")}
                          onChange={(e) => changeDiet(d.key, { guest_label: e.target.value })}
                        />
                      </div>
                      <div className="flex flex-col gap-1 sm:col-span-2">
                        <Label htmlFor={`d-guests-${d.key}`}>{t("dietGuests")}</Label>
                        <Input
                          id={`d-guests-${d.key}`}
                          inputMode="numeric"
                          value={d.guests}
                          onChange={(e) => changeDiet(d.key, { guests: e.target.value })}
                        />
                      </div>
                      <div className="flex flex-col gap-1 sm:col-span-6">
                        <Label htmlFor={`d-req-${d.key}`}>{t("requirement")}</Label>
                        <Input
                          id={`d-req-${d.key}`}
                          value={d.requirement}
                          maxLength={300}
                          onChange={(e) => changeDiet(d.key, { requirement: e.target.value })}
                        />
                      </div>
                      <fieldset className="sm:col-span-12">
                        <legend className="mb-1 text-sm font-medium">{t("allergens")}</legend>
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {allergenKeys.map((a) => (
                            <label key={a} className="flex min-h-11 items-center gap-2">
                              <input
                                data-controlled={d.allergens.includes(a)}
                                type="checkbox"
                                className="accent-primary size-5"
                                checked={d.allergens.includes(a)}
                                onChange={(e) =>
                                  changeDiet(d.key, {
                                    allergens: e.target.checked
                                      ? [...d.allergens, a]
                                      : d.allergens.filter((x) => x !== a),
                                  })
                                }
                              />
                              {ta(a)}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    </fieldset>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="mt-1"
                      onClick={() => {
                        setDietary((ds) => ds.filter((x) => x.key !== d.key));
                        setDirty(true);
                      }}
                    >
                      {t("removeDietary")}
                    </Button>
                  </li>
                ))}
              </ol>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="self-start"
              disabled={dietary.length >= MAX_SHEET_ROWS}
              onClick={() => {
                setDietary((ds) => [
                  ...ds,
                  { key: take(), guest_label: "", guests: "1", requirement: "", allergens: [] },
                ]);
                setDirty(true);
              }}
            >
              {t("addDietary")}
            </Button>
          </BoxBody>
        </TintBox>

        {problems.length ? (
          <Alert tone="danger">
            <ul className="list-disc pl-4">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton disabled={problems.length > 0}>{t("saveDraft")}</SubmitButton>
          {dirty ? (
            <span className="text-muted-foreground text-sm" role="status">
              {t("unsaved")}
            </span>
          ) : null}
        </div>
      </ActionForm>
    </div>
  );
}
