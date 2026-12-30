"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Label } from "@/components/ui/form-controls";
import { formatPence } from "@/core/money";
import { cn } from "@/lib/utils";
import { checkBill, quantityWords, unitPounds, unitPrice, type Difference } from "../bill-check";
import { decideLine, saveCheck } from "../bill-check-actions";
import type { BilledLine } from "../bill-load";

/** Pence as text, as pounds in a field: "650.0000" as "6.50". */
const inField = (pence: string) => unitPrice(pence).replace(/[£,]/g, "");

/** What the bill says for each delivered line, starting from what arrived at the price it was ordered at. */
export function CheckForm({
  orgSlug,
  bill,
  lines,
  cancel,
}: {
  orgSlug: string;
  bill: { id: string; seen: string; net_pence: number };
  lines: BilledLine[];
  cancel: React.ReactNode;
}) {
  const t = useTranslations("finance.bills.check");
  const tu = useTranslations("stock.units");
  const [rows, setRows] = useState(() =>
    lines.map((l) => ({
      quantity: String(Number(l.quantities[2])),
      price: inField(l.prices[1]),
      off: false,
    })),
  );
  const set = (i: number, over: Partial<(typeof rows)[number]>) =>
    setRows((was) => was.map((r, n) => (n === i ? { ...r, ...over } : r)));
  const said = rows.map((r) => ({
    quantity: r.quantity.replace(/[,\s]/g, ""),
    price: unitPounds(r.price) ?? "",
  }));
  const checked = checkBill(
    lines.map((l, i) => ({
      ordered: null,
      price: l.prices[0],
      arrived: l.quantities[1],
      billed: rows[i].off ? "" : said[i].quantity,
      billedPrice: said[i].price,
    })),
  );
  const left =
    Math.max(0, bill.net_pence - checked.total.billed) ||
    Math.min(0, bill.net_pence - checked.least);
  return (
    <ActionForm action={saveCheck} errorInView>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="bill" value={bill.id} />
      <input type="hidden" name="seen" value={bill.seen} />
      <input
        type="hidden"
        name="lines"
        value={JSON.stringify(
          lines.flatMap((l, i) =>
            rows[i].off
              ? []
              : [
                  {
                    movement_id: l.movement_id,
                    quantity: said[i].quantity,
                    unit_cost_exact: said[i].price,
                  },
                ],
          ),
        )}
      />
      <p>{t("about")}</p>
      <ul className="flex flex-col">
        {lines.map((l, i) => {
          const unit = tu(l.unit as "kg");
          const diff = checked.lines[i]?.difference ?? 0;
          return (
            <li
              key={l.line_id}
              className="border-border grid grid-cols-2 items-end gap-3 border-b py-3 sm:grid-cols-[1fr_7rem_7rem_9rem]"
            >
              <div className="max-sm:col-span-2">
                <p className={cn("font-semibold", rows[i].off && "line-through")}>{l.name}</p>
                <p className="text-muted-foreground text-sm">
                  {t("arrivedAt", {
                    quantity: `${quantityWords(l.quantities[1])} ${unit}`,
                    price: unitPrice(l.prices[0]),
                  })}
                </p>
                <button
                  type="button"
                  className="text-accent-text min-h-11 font-bold underline-offset-4 hover:underline"
                  aria-label={t(rows[i].off ? "putBackOf" : "takeOffOf", { item: l.name })}
                  onClick={() => set(i, { off: !rows[i].off })}
                >
                  {t(rows[i].off ? "putBack" : "takeOff")}
                </button>
              </div>
              {rows[i].off ? null : (
                <>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`q-${l.line_id}`}>{t("billedIn", { unit })}</Label>
                    <Input
                      id={`q-${l.line_id}`}
                      aria-label={`${l.name}: ${t("billedIn", { unit })}`}
                      inputMode="decimal"
                      maxLength={12}
                      value={rows[i].quantity}
                      onChange={(e) => set(i, { quantity: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`p-${l.line_id}`}>{t("price")}</Label>
                    <Input
                      id={`p-${l.line_id}`}
                      aria-label={`${l.name}: ${t("price")}`}
                      inputMode="decimal"
                      maxLength={12}
                      value={rows[i].price}
                      onChange={(e) => set(i, { price: e.target.value })}
                    />
                  </div>
                  <p className="text-right tabular-nums max-sm:col-span-2 sm:pb-3">
                    <span className="block font-bold">
                      {checked.lines[i] ? formatPence(checked.lines[i].billed) : "–"}
                    </span>
                    {diff ? (
                      <span
                        className={cn(
                          "text-sm font-semibold",
                          diff > 0 ? "text-(--danger-text)" : "text-muted-foreground",
                        )}
                      >
                        {t(diff > 0 ? "tooMuch" : "less", { amount: formatPence(Math.abs(diff)) })}
                      </span>
                    ) : null}
                  </p>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <p role="status" className={cn("font-semibold", left < 0 && "text-(--danger-text)")}>
        {t("linesCome", {
          lines: formatPence(checked.total.billed),
          bill: formatPence(bill.net_pence),
        })}{" "}
        {left === 0
          ? t("addsUp")
          : t(left > 0 ? "left" : "over", { amount: formatPence(Math.abs(left)) })}
      </p>
      <div className="flex flex-wrap gap-3">
        <SubmitButton disabled={left < 0}>{t("save")}</SubmitButton>
        {cancel}
      </div>
    </ActionForm>
  );
}

/** What to do about one difference. */
export function DecideForm({
  orgSlug,
  bill,
  difference: d,
  mayCost,
}: {
  orgSlug: string;
  bill: { id: string; seen: string };
  difference: Pick<Difference<BilledLine>, "part" | "pence" | "claim" | "line">;
  /** May change the cost of the item in Stock too. */
  mayCost: boolean;
}) {
  const t = useTranslations("finance.bills.check");
  const [dropping, setDropping] = useState(false);
  const fields = (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="bill" value={bill.id} />
      <input type="hidden" name="seen" value={bill.seen} />
      <input type="hidden" name="lineId" value={d.line.line_id} />
      <input type="hidden" name="part" value={d.part} />
    </>
  );
  const asked = !!d.claim && !d.claim.dropped;
  const accepted = d.part === "price" && d.line.decision === "accept";
  if (dropping)
    return (
      <ActionForm action={decideLine} className="w-full">
        {fields}
        <input type="hidden" name="decision" value="drop" />
        <Field id={`drop-${d.line.line_id}`} label={t("dropWhy")} hint={t("dropHint")}>
          <Input name="reason" required minLength={2} maxLength={300} />
        </Field>
        <div className="flex flex-wrap gap-3">
          <SubmitButton variant="secondary">{t("drop")}</SubmitButton>
          <Button type="button" variant="ghost" size="lg" onClick={() => setDropping(false)}>
            {t("keepAsking")}
          </Button>
        </div>
      </ActionForm>
    );
  return (
    <div className="flex flex-wrap items-center gap-3 md:max-w-96 md:justify-end">
      {d.part === "price" && !accepted ? (
        <ActionForm action={decideLine} className="contents">
          {fields}
          <input type="hidden" name="decision" value="accept" />
          <SubmitButton size="md" variant="secondary">
            {t("accept")}
          </SubmitButton>
          {mayCost ? (
            <label className="order-last flex min-h-11 basis-full items-center gap-2 text-sm md:justify-end">
              <input type="checkbox" name="newCost" value="on" className="accent-primary size-5" />
              {t("newCost")}
            </label>
          ) : null}
        </ActionForm>
      ) : null}
      {!asked ? (
        <ActionForm action={decideLine} className="flex-row">
          {fields}
          <input type="hidden" name="decision" value="credit" />
          <SubmitButton size="md" variant={d.part === "short" ? "primary" : "secondary"}>
            {t("ask")}
          </SubmitButton>
        </ActionForm>
      ) : null}
      {d.part === "short" && !d.claim?.dropped ? (
        <Button
          type="button"
          variant="ghost"
          className="max-md:-ml-4"
          onClick={() => setDropping(true)}
        >
          {t(asked ? "stop" : "dont")}
        </Button>
      ) : null}
    </div>
  );
}
