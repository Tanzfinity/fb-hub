"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Label, Input } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { BusinessColours } from "@/core/business-colours/choice";
import { readHex } from "@/core/business-colours/maths";
import { PALETTE_IDS, PALETTES, type PaletteId } from "@/core/business-colours/palettes";
import { COLOUR_PICKER_START, SUNRISE_COLOURS } from "@/core/business-colours/sunrise";
import { themeTokens } from "@/core/business-colours/theme";
import { cn } from "@/lib/utils";
import { updateBusinessColours } from "../actions";
import { ColoursPreview } from "./colours-preview";

type Pick = "sunrise" | "own" | PaletteId;
const pickOf = (saved: BusinessColours | null): Pick =>
  !saved ? "sunrise" : "palette" in saved ? saved.palette : "own";

/** Settings, Colours: a palette or the business's own colours, seen before they are saved. */
export function ColoursForm({
  orgSlug,
  saved,
  demo,
}: {
  orgSlug: string;
  saved: BusinessColours | null;
  /** Visitors share a demo: they may look, and nothing is saved. */
  demo: boolean;
}) {
  const t = useTranslations("settings.colours");
  const own = saved && !("palette" in saved) ? saved : null;
  const [pick, setPick] = useState<Pick>(pickOf(saved));
  const [main, setMain] = useState(own?.main ?? "");
  const [support, setSupport] = useState(own?.support ?? "");
  const [page, setPage] = useState(own?.page ?? "");

  const [mainHex, supportHex, pageHex] = [readHex(main), readHex(support), readHex(page)];
  const chosen: BusinessColours | null =
    pick === "sunrise"
      ? null
      : pick !== "own"
        ? { palette: pick }
        : mainHex && supportHex
          ? { main: mainHex, support: supportHex, ...(pageHex ? { page: pageHex } : {}) }
          : null;
  const unfinished = pick === "own" && (!chosen || (page.trim() !== "" && !pageHex));
  const name =
    pick === "sunrise" || (pick === "own" && !chosen)
      ? t("sunrise")
      : pick === "own"
        ? t("own.title")
        : t(`palettes.${pick}`);
  const darker =
    pick === "own" && chosen && mainHex && themeTokens(chosen, "light").cta !== mainHex;

  const field = (
    key: "main" | "support" | "page",
    value: string,
    set: (value: string) => void,
    optional = false,
  ) => (
    <ColourField
      id={`own-${key}`}
      name={key}
      label={t(`own.${key}`)}
      hint={optional ? t("own.pageHint") : undefined}
      pickLabel={t("own.pick", { name: t(`own.${key}`) })}
      error={value.trim() !== "" && !readHex(value) ? t("own.notAColour") : undefined}
      value={value}
      onChange={(v) => {
        set(v);
        setPick("own");
      }}
    />
  );

  return (
    <ActionForm action={updateBusinessColours}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {demo ? <Alert tone="info">{t("demo")}</Alert> : null}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          <TintBox heading="h2" title={t("palettesTitle")} tone="peach">
            <BoxBody>
              <fieldset>
                <legend className="sr-only">{t("palettesTitle")}</legend>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                  <Tile
                    value="sunrise"
                    label={t("sunrise")}
                    hint={t("sunriseHint")}
                    colours={SUNRISE_COLOURS}
                    pick={pick}
                    onPick={setPick}
                  />
                  {PALETTE_IDS.map((id) => (
                    <Tile
                      key={id}
                      value={id}
                      label={t(`palettes.${id}`)}
                      colours={PALETTES[id].colours}
                      pick={pick}
                      onPick={setPick}
                    />
                  ))}
                </div>
              </fieldset>
            </BoxBody>
          </TintBox>
          <TintBox
            heading="h2"
            title={t("own.title")}
            description={t("own.description")}
            tone="cream"
          >
            <BoxBody>
              <fieldset className="flex flex-col gap-4">
                <legend className="sr-only">{t("own.title")}</legend>
                <Tile
                  value="own"
                  label={t("own.use")}
                  colours={chosen && pick === "own" ? [mainHex!, supportHex!] : []}
                  pick={pick}
                  onPick={setPick}
                />
                <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-3">
                  {field("main", main, setMain)}
                  {field("support", support, setSupport)}
                  {field("page", page, setPage, true)}
                </div>
                <p role="status" className="text-[15px] empty:hidden">
                  {pick === "own" && !chosen ? t("own.needsBoth") : darker ? t("own.darker") : null}
                </p>
              </fieldset>
            </BoxBody>
          </TintBox>
        </div>
        <div className="flex flex-col gap-6 lg:sticky lg:top-24">
          <ColoursPreview choice={chosen} name={name} />
          {demo ? null : (
            <div className="flex flex-wrap gap-3">
              <SubmitButton disabled={unfinished}>{t("save")}</SubmitButton>
              {saved ? (
                <SubmitButton
                  variant="secondary"
                  // The tile follows first, so the form that is sent says Sunrise.
                  onClick={() => flushSync(() => setPick("sunrise"))}
                >
                  {t("back")}
                </SubmitButton>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </ActionForm>
  );
}

function Tile({
  value,
  label,
  hint,
  colours,
  pick,
  onPick,
}: {
  value: Pick;
  label: string;
  hint?: string;
  colours: readonly string[];
  pick: Pick;
  onPick: (value: Pick) => void;
}) {
  return (
    <label className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-16 cursor-pointer items-center gap-3 rounded-(--radius-pick) border-[1.5px] px-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2">
      <input
        type="radio"
        name="choice"
        value={value}
        checked={pick === value}
        data-controlled={pick === value ? "true" : "false"}
        onChange={() => onPick(value)}
        className="accent-primary size-5 shrink-0"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold break-words">{label}</span>
        {hint ? <span className="text-muted-foreground text-sm">{hint}</span> : null}
      </span>
      {colours.length ? (
        <span
          aria-hidden
          className="border-border flex h-9 w-[70px] shrink-0 overflow-hidden rounded-sm border"
        >
          {colours.map((c) => (
            <span key={c} className="flex-1" style={{ backgroundColor: c }} />
          ))}
        </span>
      ) : null}
    </label>
  );
}

/** The device's own colour picker beside the six-digit code, for a colour from a brand sheet. */
function ColourField({
  id,
  name,
  label,
  hint,
  pickLabel,
  error,
  value,
  onChange,
}: {
  id: string;
  name: string;
  label: string;
  hint?: string;
  pickLabel: string;
  error?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const hex = readHex(value);
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={pickLabel}
          value={hex ?? COLOUR_PICKER_START}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            "border-input bg-surface h-11 w-14 shrink-0 cursor-pointer rounded-sm border-[1.5px] p-1",
            !hex && "opacity-50",
          )}
        />
        <Input
          id={id}
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="#"
          maxLength={9}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? `${id}-note` : undefined}
          className="min-w-0"
        />
      </div>
      {note ? (
        <p
          id={`${id}-note`}
          className={error ? "text-danger text-sm font-semibold" : "text-muted-foreground text-sm"}
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}
