"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { formatPence } from "@/core/money";
import {
  applyRise,
  canShare,
  isDriven,
  SALES_DRIVERS,
  salesFromDrivers,
  shareOfSales,
  spreadYear,
  sumOf,
  type BudgetArea,
  type BudgetLine,
  type SalesDriver,
} from "../budget";
import { saveBudgetLine } from "../budget-actions";
import { readDriver, readMonth } from "../budget-schemas";
import { parsePercent, penceToInput } from "../money";
import { formatMonth } from "../months";
import type { LineKey } from "../statement";

export type LineFormProps = {
  orgSlug: string;
  id: string;
  area: BudgetArea;
  line: LineKey;
  how: BudgetLine["how"];
  share: string;
  months: string[];
  /** What is typed for each month: "" is not filled in. */
  typed: string[];
  drivers: Record<string, string[]>;
  /** The sales a share is taken of. */
  sales: (number | null)[];
  rise: { bp: number; from: number } | null;
  /** The revision that was read; null when the line is not in the budget yet. */
  seen: number | null;
  /** Wages of others that this person can't see. */
  hidden: boolean;
  canRemove: boolean;
};

const toInput = (p: number) => (p < 0 ? `-${penceToInput(-p)}` : penceToInput(p));

/** Twelve months of one line: typed, worked out from what drives the sales, or a share of them. */
export function BudgetLineForm(o: LineFormProps) {
  const t = useTranslations("finance.budgets");
  const [how, setHow] = useState(o.how);
  const [typed, setTyped] = useState(o.typed);
  const [drivers, setDrivers] = useState(o.drivers);
  const [share, setShare] = useState(o.share);
  const [year, setYear] = useState("");
  const { months, line } = o;
  const driven = isDriven(line) ? SALES_DRIVERS[line] : null;

  const read = typed.map((v) => readMonth(v) ?? null);
  const bp = parsePercent(share);
  const amounts =
    how === "typed"
      ? o.rise
        ? applyRise(read, o.rise.bp, o.rise.from)
        : read
      : how === "share"
        ? o.sales.map((s) => (bp.ok && bp.bp !== null ? shareOfSales(s, bp.bp) : null))
        : months.map((m, i) =>
            isDriven(line)
              ? salesFromDrivers(
                  line,
                  Object.fromEntries(
                    driven!.map((d) => [d, readDriver(d, drivers[d]?.[i] ?? "") ?? null]),
                  ),
                  m,
                )
              : null,
          );
  const total = sumOf(amounts);
  const words = (p: number | null) => (p === null ? t("form.unknown") : formatPence(p));
  const whole = readMonth(year);

  const boxes = (
    name: (i: number) => string,
    values: string[],
    set: (next: string[]) => void,
    mode: "decimal" | "numeric",
  ) => (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {months.map((m, i) => (
        <Field key={m} id={`line-${name(i)}`} label={formatMonth(m)}>
          <Input
            name={name(i)}
            value={values[i] ?? ""}
            onChange={(e) => set(values.map((v, j) => (j === i ? e.target.value : v)))}
            inputMode={mode}
            autoComplete="off"
            className="text-right tabular-nums"
          />
        </Field>
      ))}
    </div>
  );
  const fill = (values: string[], set: (next: string[]) => void) => (
    <Button
      type="button"
      variant="secondary"
      className="self-start"
      disabled={!values[0]}
      onClick={() => set(values.map(() => values[0]))}
    >
      {t("form.fill")}
    </Button>
  );

  return (
    <>
      <ActionForm action={saveBudgetLine}>
        <input type="hidden" name="orgSlug" value={o.orgSlug} />
        <input type="hidden" name="id" value={o.id} />
        <input type="hidden" name="area" value={o.area} />
        <input type="hidden" name="line" value={line} />
        <input type="hidden" name="seen" value={o.seen ?? ""} />
        {o.hidden ? (
          <>
            <Alert tone="warning">{t("form.hidden")}</Alert>
            <CheckboxTile
              name="replace"
              value="1"
              label={t("form.replace")}
              className="self-start"
            />
          </>
        ) : null}
        {driven || canShare(line) ? (
          <div className="max-w-md">
            <Field id="line-how" label={t("form.how")}>
              <Select
                name="how"
                value={how}
                onChange={(e) => setHow(e.target.value as BudgetLine["how"])}
              >
                <option value="typed">{t("form.typed")}</option>
                {driven ? (
                  <option value="drivers">
                    {t("form.drivers", { what: t(`what.${line as keyof typeof SALES_DRIVERS}`) })}
                  </option>
                ) : (
                  <option value="share">{t("form.share")}</option>
                )}
              </Select>
            </Field>
          </div>
        ) : (
          <input type="hidden" name="how" value="typed" />
        )}

        {how === "typed" ? (
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-3 font-semibold">{t("form.months")}</legend>
            {boxes((i) => `m${i}`, typed, setTyped, "decimal")}
            <div className="flex flex-wrap items-end gap-3">
              {fill(typed, setTyped)}
              <Field id="line-year" label={t("form.yearAmount")}>
                <Input
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  inputMode="decimal"
                  autoComplete="off"
                />
              </Field>
              <Button
                type="button"
                variant="secondary"
                disabled={whole === null || whole === undefined}
                onClick={() => {
                  setTyped(spreadYear(whole!).map(toInput));
                  setYear("");
                }}
              >
                {t("form.spread")}
              </Button>
            </div>
          </fieldset>
        ) : null}
        {how === "drivers" && driven
          ? driven.map((d: SalesDriver) => {
              const values = drivers[d] ?? months.map(() => "");
              const set = (next: string[]) => setDrivers((old) => ({ ...old, [d]: next }));
              return (
                <fieldset key={d} className="flex flex-col gap-3">
                  <legend className="mb-3 font-semibold">{t(`drivers.${d}`)}</legend>
                  {boxes((i) => `${d}_${i}`, values, set, "decimal")}
                  {fill(values, set)}
                </fieldset>
              );
            })
          : null}
        {how === "share" ? (
          <div className="max-w-md">
            <Field id="line-share" label={t("form.shareLabel")} hint={t("form.shareOfArea")}>
              <Input
                name="share"
                value={share}
                onChange={(e) => setShare(e.target.value)}
                inputMode="decimal"
                autoComplete="off"
              />
            </Field>
          </div>
        ) : null}

        <div className="flex flex-col gap-1">
          {how === "typed" ? null : (
            <ul className="text-muted-foreground grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-4">
              {months.map((m, i) => (
                <li key={m}>
                  {t("form.result", { month: formatMonth(m), amount: words(amounts[i]) })}
                </li>
              ))}
            </ul>
          )}
          <p role="status" className="font-semibold">
            {how === "typed" && o.rise && total !== null
              ? t("form.rise", {
                  share: `${o.rise.bp / 100}%`,
                  month: formatMonth(months[o.rise.from]),
                  amount: formatPence(total),
                })
              : t("form.year", { amount: words(total) })}
          </p>
        </div>
        <SubmitButton className="self-start">{t("form.save")}</SubmitButton>
      </ActionForm>
      {o.canRemove ? (
        <ActionForm action={saveBudgetLine}>
          <input type="hidden" name="orgSlug" value={o.orgSlug} />
          <input type="hidden" name="id" value={o.id} />
          <input type="hidden" name="area" value={o.area} />
          <input type="hidden" name="line" value={line} />
          <input type="hidden" name="how" value="typed" />
          <input type="hidden" name="seen" value={o.seen ?? ""} />
          <input type="hidden" name="remove" value="1" />
          <SubmitButton variant="secondary" className="self-start">
            {t("form.remove")}
          </SubmitButton>
        </ActionForm>
      ) : null}
    </>
  );
}
