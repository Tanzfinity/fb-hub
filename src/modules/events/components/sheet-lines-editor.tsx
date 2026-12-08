"use client";

import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { MAX_SHEET_ROWS, SHEET_SECTIONS, type SheetSection } from "../constants";
import { isLineLocked, move, nextLineKey, type LineDraft } from "../sheet-lines";

/**
 * The list of function sheet lines: section, time, description, quantity, price and notes,
 * with reordering. Used by the sheet editor and the template editor. It is controlled:
 * the parent owns the drafts and turns them into a payload (see `draftsToPayload`).
 * `showPrices` hides the price column; `lockPriced` stops lines that carry a price from
 * being deleted or having their quantity changed (for people who cannot see prices).
 */
export function SheetLinesEditor({
  lines,
  showPrices,
  lockPriced,
  onChange,
}: {
  lines: LineDraft[];
  showPrices: boolean;
  lockPriced: boolean;
  onChange: (lines: LineDraft[]) => void;
}) {
  const t = useTranslations("events.sheet");
  const te = useTranslations("events");

  const change = (key: number, patch: Partial<LineDraft>) =>
    onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <>
      {lines.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("noLines")}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {lines.map((l, i) => {
            const locked = isLineLocked(l, lockPriced);
            return (
              <li key={l.key} className="border-border rounded-md border p-3">
                <fieldset className="grid gap-3 sm:grid-cols-12">
                  <legend className="sr-only">{t("lineLegend", { n: i + 1 })}</legend>
                  <div className="flex flex-col gap-1 sm:col-span-3">
                    <Label htmlFor={`l-sec-${l.key}`}>{t("section")}</Label>
                    <Select
                      id={`l-sec-${l.key}`}
                      value={l.section}
                      onChange={(e) => change(l.key, { section: e.target.value as SheetSection })}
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
                      onChange={(e) => change(l.key, { at_time: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-7">
                    <Label htmlFor={`l-desc-${l.key}`}>{t("description")}</Label>
                    <Input
                      id={`l-desc-${l.key}`}
                      value={l.description}
                      maxLength={300}
                      onChange={(e) => change(l.key, { description: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <Label htmlFor={`l-qty-${l.key}`}>{t("quantity")}</Label>
                    <Input
                      id={`l-qty-${l.key}`}
                      inputMode="numeric"
                      value={l.quantity}
                      disabled={locked}
                      onChange={(e) => change(l.key, { quantity: e.target.value })}
                    />
                  </div>
                  {showPrices ? (
                    <div className="flex flex-col gap-1 sm:col-span-3">
                      <Label htmlFor={`l-price-${l.key}`}>{t("price")}</Label>
                      <Input
                        id={`l-price-${l.key}`}
                        inputMode="decimal"
                        value={l.price}
                        onChange={(e) => change(l.key, { price: e.target.value })}
                      />
                    </div>
                  ) : null}
                  <div
                    className={
                      showPrices
                        ? "flex flex-col gap-1 sm:col-span-7"
                        : "flex flex-col gap-1 sm:col-span-10"
                    }
                  >
                    <Label htmlFor={`l-notes-${l.key}`}>{t("lineNotes")}</Label>
                    <Input
                      id={`l-notes-${l.key}`}
                      value={l.notes}
                      maxLength={500}
                      onChange={(e) => change(l.key, { notes: e.target.value })}
                    />
                  </div>
                </fieldset>
                {locked ? (
                  <p className="text-muted-foreground mt-2 text-sm">{t("pricedLocked")}</p>
                ) : null}
                <div className="mt-2 flex gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t("moveUp", { n: i + 1 })}
                    disabled={i === 0}
                    onClick={() => onChange(move(lines, i, -1))}
                  >
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t("moveDown", { n: i + 1 })}
                    disabled={i === lines.length - 1}
                    onClick={() => onChange(move(lines, i, 1))}
                  >
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t("removeLine", { n: i + 1 })}
                    disabled={locked}
                    onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="h-11 self-start sm:h-9"
        disabled={lines.length >= MAX_SHEET_ROWS}
        onClick={() => {
          const last = lines[lines.length - 1];
          onChange([
            ...lines,
            {
              key: nextLineKey(lines),
              section: last?.section ?? "timings",
              at_time: "",
              description: "",
              quantity: "",
              price: "",
              notes: "",
            },
          ]);
        }}
      >
        <Plus aria-hidden />
        {t("addLine")}
      </Button>
    </>
  );
}
