"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/form-controls";
import { SheetLinesEditor } from "./sheet-lines-editor";
import { saveSheet } from "../actions";
import { MAX_SHEET_ROWS, type DietaryNeed, type SheetLine } from "../constants";
import { draftsToPayload, linesToDrafts, toWhole, type LineDraft } from "../sheet-lines";

type DietaryDraft = {
  key: number;
  guest_label: string;
  guests: string;
  requirement: string;
  allergens: string[];
};

/**
 * The working function sheet: timings, food, drinks, room, equipment and staffing
 * lines (with prices only managers see) and the guests' dietary needs. Saving keeps
 * a draft; the team only sees a version once it is issued.
 */
export function SheetEditor({
  orgSlug,
  eventId,
  lines: initialLines,
  dietary: initialDietary,
  allergenKeys,
}: {
  orgSlug: string;
  eventId: string;
  lines: SheetLine[];
  dietary: DietaryNeed[];
  allergenKeys: string[];
}) {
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
    const built = draftsToPayload(lines);
    for (const p of built.problems) {
      found.push(t(p.code === "quantity" ? "problemQuantity" : "problemPrice", { line: p.line }));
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
  }, [lines, dietary, t]);

  return (
    <ActionForm action={saveSheet} onSuccess={() => setDirty(false)} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="lines" value={JSON.stringify(payloadLines)} />
      <input type="hidden" name="dietary" value={JSON.stringify(payloadDietary)} />

      <section aria-labelledby="sheet-lines" className="flex flex-col gap-3">
        <h2 id="sheet-lines" className="text-lg font-semibold">
          {t("linesTitle")}
        </h2>
        <p className="text-muted-foreground text-sm">{t("linesHint")}</p>
        <SheetLinesEditor
          lines={lines}
          showPrices
          lockPriced={false}
          onChange={(next) => {
            setLines(next);
            setDirty(true);
          }}
        />
      </section>

      <section aria-labelledby="sheet-dietary" className="flex flex-col gap-3">
        <h2 id="sheet-dietary" className="text-lg font-semibold">
          {t("dietaryTitle")}
        </h2>
        <Alert tone="warning">{t("dietaryWarning")}</Alert>
        <p className="text-muted-foreground text-sm">{t("dietaryHint")}</p>
        {dietary.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noDietary")}</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {dietary.map((d, i) => (
              <li key={d.key} className="border-border rounded-lg border p-3">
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
                        <label key={a} className="flex items-center gap-1.5 text-sm">
                          <input
                            type="checkbox"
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
                  className="mt-2"
                  onClick={() => {
                    setDietary((ds) => ds.filter((x) => x.key !== d.key));
                    setDirty(true);
                  }}
                >
                  <Trash2 aria-hidden />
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
          <Plus aria-hidden />
          {t("addDietary")}
        </Button>
      </section>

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
  );
}
