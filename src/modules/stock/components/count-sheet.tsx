"use client";

import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { useTranslations } from "next-intl";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Textarea } from "@/components/ui/form-controls";
import { recordCount, submitStocktake } from "../actions";
import { formatQuantity, type StockUnit } from "../constants";
import { CountSaver } from "../count-saver";

type Item = {
  id: string;
  name: string;
  unit: StockUnit;
  storage_area: string | null;
  on_hand: number;
};

/**
 * The counting screen. Each count saves when the person leaves the box (with a device
 * id, so a retry is recorded once); the last count for an item wins. Submitting saves what is
 * still to be saved, then applies the counts to stock on hand.
 */
export function CountSheet({
  orgSlug,
  stocktakeId,
  items,
  counted,
  showExpected,
}: {
  orgSlug: string;
  stocktakeId: string;
  items: Item[];
  counted: Record<string, number>;
  showExpected: boolean;
}) {
  const t = useTranslations("stock");
  const [search, setSearch] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, startSubmit] = useTransition();
  const [saver] = useState(
    () =>
      new CountSaver(
        items.map((i) => i.id),
        counted,
        async (count) => {
          const result = await recordCount({ orgSlug, stocktakeId, ...count });
          return { ok: result.status !== "error", message: result.message };
        },
        setError,
      ),
  );
  const rows = useSyncExternalStore(saver.subscribe, saver.rows, saver.rows);

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<string, Item[]>();
    for (const item of items) {
      if (q && !item.name.toLowerCase().includes(q)) continue;
      const area = item.storage_area ?? "";
      map.set(area, [...(map.get(area) ?? []), item]);
    }
    return [...map.entries()].sort(([a], [b]) =>
      a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "en-GB"),
    );
  }, [items, search]);

  const countedCount = saver.counted();
  const unsaved = Object.entries(rows).filter(
    ([, r]) => r.status === "failed" || r.status === "invalid",
  );

  const submit = () => {
    if (submitting) return;
    setError(null);
    if (countedCount === 0) {
      setError(t("count.nothing"));
      return;
    }
    startSubmit(async () => {
      if (!(await saver.flush())) {
        setError((e) => e ?? t("count.unsaved"));
        return;
      }
      try {
        const result = await submitStocktake({ orgSlug, stocktakeId, note });
        if (result?.status === "error") setError(result.message ?? t("count.submitFailed"));
      } catch (e) {
        // The redirect to the finished stocktake arrives as an error; anything else is no answer.
        unstable_rethrow(e);
        setError(t("count.submitFailed"));
      }
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex w-full max-w-xs flex-col gap-1">
          <Label htmlFor="count-search">{t("count.search")}</Label>
          <Input
            id="count-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <p className="font-bold" aria-live="polite">
          {t("count.progress", { counted: countedCount, total: items.length })}
        </p>
      </div>

      <TintBox heading="h2" tone="peach" title={t("quick.count")} count={items.length}>
        {groups.map(([area, list]) => (
          <section key={area || "_none"} className="border-border border-t">
            <h3 className="px-5 pt-4 pb-1 font-bold">{area || t("count.noArea")}</h3>
            <ul className="divide-border divide-y">
              {list.map((item) => {
                const row = rows[item.id];
                const inputId = `count-${item.id}`;
                const hintId = `${inputId}-hint`;
                return (
                  <li key={item.id} className="flex flex-wrap items-center gap-3 px-5 py-2">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <label htmlFor={inputId} className="font-semibold">
                        {item.name}
                      </label>
                      <span id={hintId} className="text-muted-foreground text-sm">
                        {showExpected
                          ? t("count.expected", {
                              quantity: formatQuantity(item.on_hand),
                              unit: t(`units.${item.unit}`),
                            })
                          : t(`units.${item.unit}`)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        id={inputId}
                        inputMode="decimal"
                        className="w-28 text-right"
                        value={row.value}
                        aria-describedby={hintId}
                        aria-invalid={row.status === "invalid" || undefined}
                        onChange={(e) => saver.type(item.id, e.target.value)}
                        onBlur={() => void saver.save(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            (e.target as HTMLInputElement).blur();
                          }
                        }}
                      />
                      <span className="flex w-20 shrink-0 items-center" aria-live="polite">
                        {row.status === "saving" ? (
                          <span className="text-muted-foreground">{t("count.saving")}</span>
                        ) : row.status === "saved" ? (
                          <span>{t("count.saved")}</span>
                        ) : row.status === "failed" ? (
                          <button
                            type="button"
                            className="min-h-11 text-left font-bold text-(--danger-text) underline underline-offset-4"
                            onClick={() => void saver.save(item.id)}
                            aria-label={t("count.retry")}
                          >
                            {t("count.notSaved")}
                          </button>
                        ) : row.status === "invalid" ? (
                          <span className="font-bold text-(--danger-text)">
                            {t("count.invalid")}
                          </span>
                        ) : null}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {groups.length === 0 ? (
          <p className="border-border text-muted-foreground border-t px-5 py-4">
            {t("count.noMatch")}
          </p>
        ) : null}
      </TintBox>

      <TintBox
        heading="h2"
        tone="mauve"
        title={t("count.finish")}
        description={t("count.finishHint")}
      >
        <BoxBody>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {unsaved.length > 0 ? (
            <Alert tone="warning">{t("count.unsavedList", { count: unsaved.length })}</Alert>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="count-note">
              {t("count.note")}
              <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
            </Label>
            <Textarea
              id="count-note"
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <Button type="button" className="self-start" onClick={submit} disabled={submitting}>
            {submitting ? t("saving") : t("count.submit", { count: countedCount })}
          </Button>
        </BoxBody>
      </TintBox>
    </div>
  );
}
