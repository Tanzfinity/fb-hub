"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Minus, Plus } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SeenField } from "@/components/forms/seen-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { setBreak } from "../actions";
import { BREAK_STEP, breakEdit } from "../break-edit";

/**
 * Quick break editing on a finished timesheet line: more, less, or "No break
 * taken". Paid time updates as it changes; a shorter break needs a note.
 */
export function BreakStepper({
  orgSlug,
  entryId,
  seen,
  current,
  plannedBreak,
  spanMinutes,
  young,
}: {
  orgSlug: string;
  entryId: string;
  /** The entry as the page showed it (seenEntry). */
  seen: string;
  /** The break on the line now (minutes). */
  current: number;
  /** The rota shift's break, if any (restored when "No break taken" is unticked). */
  plannedBreak: number | null;
  /** Clock-in to clock-out, minutes. */
  spanMinutes: number;
  young: boolean;
}) {
  const t = useTranslations("time.sheets.breakEdit");
  const id = useId();
  const [value, setValue] = useState(current);
  const [lastNonZero, setLastNonZero] = useState(current || plannedBreak || 30);
  const edit = breakEdit({ current, next: value, spanMinutes, young });
  const set = (n: number) => {
    const next = breakEdit({ current, next: n, spanMinutes, young }).next;
    if (next > 0) setLastNonZero(next);
    setValue(next);
  };
  const paid = Math.max(0, spanMinutes - edit.next);
  const changed = edit.next !== current;

  return (
    <ActionForm action={setBreak} className="gap-2">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="entryId" value={entryId} />
      <SeenField value={seen} />
      <input type="hidden" name="minutes" value={edit.next} />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold" id={`${id}-label`}>
          {t("label")}
        </span>
        <div role="group" aria-labelledby={`${id}-label`} className="flex items-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="secondary"
            aria-label={t("less")}
            disabled={edit.next === 0}
            onClick={() => set(value - BREAK_STEP)}
          >
            <Minus aria-hidden />
          </Button>
          <output
            aria-live="polite"
            className="min-w-20 text-center text-sm font-semibold tabular-nums"
          >
            {edit.next === 0 ? t("none") : t("minutes", { n: edit.next })}
          </output>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            aria-label={t("more")}
            disabled={edit.next >= 600}
            onClick={() => set(value + BREAK_STEP)}
          >
            <Plus aria-hidden />
          </Button>
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input
            data-controlled={edit.next === 0}
            type="checkbox"
            className="size-5"
            checked={edit.next === 0}
            onChange={(e) => setValue(e.target.checked ? 0 : lastNonZero)}
          />
          {t("noBreak")}
        </label>
        <span className="text-muted-foreground text-sm tabular-nums">
          {t("paid", { h: Math.floor(paid / 60), m: paid % 60 })}
        </span>
        {edit.noBreakWarning ? (
          <Badge tone="warning">{young ? t("warnYoung") : t("warn")}</Badge>
        ) : null}
      </div>
      {edit.needsNote ? (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${id}-note`}>{t("note")}</Label>
          <Input
            id={`${id}-note`}
            name="note"
            required
            minLength={3}
            maxLength={300}
            placeholder={t("notePlaceholder")}
          />
        </div>
      ) : null}
      {changed ? (
        <SubmitButton size="sm" className="self-start">
          {t("save")}
        </SubmitButton>
      ) : null}
    </ActionForm>
  );
}
