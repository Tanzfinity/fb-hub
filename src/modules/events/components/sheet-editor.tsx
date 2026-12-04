"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { saveSheet } from "../actions";
import {
  MAX_SHEET_ROWS,
  SHEET_SECTIONS,
  type DietaryNeed,
  type SheetLine,
  type SheetSection,
} from "../constants";

type LineDraft = {
  key: number;
  section: SheetSection;
  at_time: string;
  description: string;
  quantity: string;
  price: string;
  notes: string;
};
type DietaryDraft = {
  key: number;
  guest_label: string;
  guests: string;
  requirement: string;
  allergens: string[];
};

const MONEY = /^\d{1,6}(\.\d{1,2})?$/;
const WHOLE = /^\d{1,6}$/;

function toPence(value: string): number | null {
  const v = value.trim().replace(/^£/, "").replace(/,/g, "");
  if (v === "") return null;
  if (!MONEY.test(v)) return Number.NaN;
  const [whole, frac = ""] = v.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

function toWhole(value: string): number | null {
  const v = value.trim().replace(/,/g, "");
  if (v === "") return null;
  return WHOLE.test(v) ? Number(v) : Number.NaN;
}

function move<T>(list: T[], index: number, by: number): T[] {
  const to = index + by;
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  [copy[index], copy[to]] = [copy[to], copy[index]];
  return copy;
}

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
  const te = useTranslations("events");
  const ta = useTranslations("allergens.names");
  const [nextKey, setNextKey] = useState(initialLines.length + initialDietary.length + 1);
  const [lines, setLines] = useState<LineDraft[]>(() =>
    initialLines.map((l, i) => ({
      key: i + 1,
      section: l.section,
      at_time: l.at_time ?? "",
      description: l.description,
      quantity: l.quantity === null ? "" : String(l.quantity),
      price: l.unit_price_pence === null ? "" : (l.unit_price_pence / 100).toFixed(2),
      notes: l.notes ?? "",
    })),
  );
  const [dietary, setDietary] = useState<DietaryDraft[]>(() =>
    initialDietary.map((d, i) => ({
      key: initialLines.length + i + 1,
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
  const changeLine = (key: number, patch: Partial<LineDraft>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setDirty(true);
  };
  const changeDiet = (key: number, patch: Partial<DietaryDraft>) => {
    setDietary((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));
    setDirty(true);
  };

  const { payloadLines, payloadDietary, problems } = useMemo(() => {
    const found: string[] = [];
    const pl = lines
      .filter((l) => l.description.trim() !== "")
      .map((l) => {
        const quantity = toWhole(l.quantity);
        const price = toPence(l.price);
        if (Number.isNaN(quantity)) found.push(t("problemQuantity", { line: l.description }));
        if (Number.isNaN(price)) found.push(t("problemPrice", { line: l.description }));
        return {
          section: l.section,
          at_time: l.at_time || null,
          description: l.description.trim(),
          quantity: Number.isNaN(quantity) ? null : quantity,
          unit_price_pence: Number.isNaN(price) ? null : price,
          notes: l.notes.trim() || null,
        };
      });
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
        {lines.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noLines")}</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {lines.map((l, i) => (
              <li key={l.key} className="border-border rounded-lg border p-3">
                <fieldset className="grid gap-3 sm:grid-cols-12">
                  <legend className="sr-only">{t("lineLegend", { n: i + 1 })}</legend>
                  <div className="flex flex-col gap-1 sm:col-span-3">
                    <Label htmlFor={`l-sec-${l.key}`}>{t("section")}</Label>
                    <Select
                      id={`l-sec-${l.key}`}
                      value={l.section}
                      onChange={(e) =>
                        changeLine(l.key, { section: e.target.value as SheetSection })
                      }
                    >
                      {SHEET_SECTIONS.map((s) => (
                        <option key={s} value={s}>
                          {te(`sections.${s}`)}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <Label htmlFor={`l-time-${l.key}`}>{t("time")}</Label>
                    <Input
                      id={`l-time-${l.key}`}
                      type="time"
                      value={l.at_time}
                      onChange={(e) => changeLine(l.key, { at_time: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-7">
                    <Label htmlFor={`l-desc-${l.key}`}>{t("description")}</Label>
                    <Input
                      id={`l-desc-${l.key}`}
                      value={l.description}
                      maxLength={300}
                      onChange={(e) => changeLine(l.key, { description: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <Label htmlFor={`l-qty-${l.key}`}>{t("quantity")}</Label>
                    <Input
                      id={`l-qty-${l.key}`}
                      inputMode="numeric"
                      value={l.quantity}
                      onChange={(e) => changeLine(l.key, { quantity: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-3">
                    <Label htmlFor={`l-price-${l.key}`}>{t("price")}</Label>
                    <Input
                      id={`l-price-${l.key}`}
                      inputMode="decimal"
                      value={l.price}
                      onChange={(e) => changeLine(l.key, { price: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-7">
                    <Label htmlFor={`l-notes-${l.key}`}>{t("lineNotes")}</Label>
                    <Input
                      id={`l-notes-${l.key}`}
                      value={l.notes}
                      maxLength={500}
                      onChange={(e) => changeLine(l.key, { notes: e.target.value })}
                    />
                  </div>
                </fieldset>
                <div className="mt-2 flex gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t("moveUp", { n: i + 1 })}
                    disabled={i === 0}
                    onClick={() => {
                      setLines((ls) => move(ls, i, -1));
                      setDirty(true);
                    }}
                  >
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t("moveDown", { n: i + 1 })}
                    disabled={i === lines.length - 1}
                    onClick={() => {
                      setLines((ls) => move(ls, i, 1));
                      setDirty(true);
                    }}
                  >
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t("removeLine", { n: i + 1 })}
                    onClick={() => {
                      setLines((ls) => ls.filter((x) => x.key !== l.key));
                      setDirty(true);
                    }}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="self-start"
          disabled={lines.length >= MAX_SHEET_ROWS}
          onClick={() => {
            const last = lines[lines.length - 1];
            setLines((ls) => [
              ...ls,
              {
                key: take(),
                section: last?.section ?? "timings",
                at_time: "",
                description: "",
                quantity: "",
                price: "",
                notes: "",
              },
            ]);
            setDirty(true);
          }}
        >
          <Plus aria-hidden />
          {t("addLine")}
        </Button>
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
