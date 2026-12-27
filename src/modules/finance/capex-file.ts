import type { Section } from "@/lib/report-file/model";
import { besideWords, lifeWords } from "./capex-words";
import { formatMonth } from "./months";
import type { Say } from "./pl-words";
import type { BudgetedPurchase, OwnedItem, PurchaseItem } from "./purchase-load";
import { besideBudget } from "./purchases";

/** The list of purchases and of what the business owns as tables of a file. Pure. */

type Names = (id: string | null) => string;

export function purchaseSections(
  t: Say,
  rows: PurchaseItem[],
  planned: BudgetedPurchase[],
  nameOf: Names,
): Section[] {
  return [
    {
      heading: t("capex.file.purchases"),
      columns: [
        { label: t("capex.list.purchase"), width: 2 },
        { label: t("capex.file.property"), width: 1.4 },
        { label: t("capex.file.kind") },
        { label: t("capex.file.month") },
        { label: t("capex.list.stage"), width: 1.4 },
        { label: t("capex.list.budget"), kind: "pence" },
        { label: t("capex.list.expected"), kind: "pence" },
        { label: t("capex.list.difference") },
        { label: t("capex.list.paid"), kind: "pence" },
      ],
      rows: rows.map((r) => [
        r.name,
        nameOf(r.location_id),
        t(`capex.kinds.${r.kind}`),
        r.earlier
          ? `${formatMonth(r.planned_month)}. ${t("capex.file.earlier")}`
          : formatMonth(r.planned_month),
        t(`capex.stages.${r.stage}`),
        r.budget_pence ?? t("capex.list.notInBudget"),
        r.expected_pence,
        besideWords(t, r).words,
        r.paid_pence ?? t("capex.figures.paidNone"),
      ]),
      problems: rows.map((r) => ((besideBudget(r) ?? 0) > 0 ? [7] : [])),
    },
    ...(planned.length
      ? [
          {
            heading: t("capex.file.planned"),
            columns: [
              { label: t("capex.list.purchase"), width: 2 },
              { label: t("capex.file.property"), width: 1.4 },
              { label: t("capex.file.month") },
              { label: t("capex.list.budget"), kind: "pence" as const },
            ],
            rows: planned.map((i) => [
              i.name,
              nameOf(i.location_id),
              formatMonth(i.month),
              i.amount_pence,
            ]),
          },
        ]
      : []),
  ];
}

/** `day`: how a day is written in this file. */
export function ownedSections(
  t: Say,
  items: OwnedItem[],
  nameOf: Names,
  day: (iso: string) => string,
): Section[] {
  const have = items.filter((i) => i.gone_on === null);
  const gone = items.filter((i) => i.gone_on !== null);
  const sum = (of: (i: OwnedItem) => number) => have.reduce((n, i) => n + of(i), 0);
  return [
    {
      heading: t("capex.file.owned"),
      columns: [
        { label: t("capex.items.name"), width: 2 },
        { label: t("capex.file.property"), width: 1.4 },
        { label: t("capex.items.inUseFrom") },
        { label: t("capex.items.life") },
        { label: t("capex.items.cost"), kind: "pence" },
        { label: t("capex.items.endValue"), kind: "pence" },
        { label: t("capex.items.months"), kind: "pence" },
        { label: t("capex.items.value"), kind: "pence" },
        { label: t("capex.items.left") },
      ],
      rows: have.map((i) => [
        i.name,
        nameOf(i.location_id),
        day(i.in_use_from),
        lifeWords(t, i.life_months),
        i.cost_pence,
        i.end_value_pence,
        i.month_pence,
        i.value_pence,
        i.months_left ? lifeWords(t, i.months_left) : t("capex.items.done"),
      ]),
      total: [
        t("capex.list.total"),
        "",
        "",
        "",
        sum((i) => i.cost_pence),
        sum((i) => i.end_value_pence),
        sum((i) => i.month_pence),
        sum((i) => i.value_pence),
        "",
      ],
    },
    ...(gone.length
      ? [
          {
            heading: t("capex.file.gone"),
            columns: [
              { label: t("capex.items.name"), width: 2 },
              { label: t("capex.file.property"), width: 1.4 },
              { label: t("capex.items.how") },
              { label: t("capex.items.on") },
              { label: t("capex.items.cost"), kind: "pence" as const },
              { label: t("capex.items.sold"), kind: "pence" as const },
              { label: t("pl.rows.assetSales"), kind: "pence" as const },
            ],
            rows: gone.map((i) => [
              i.name,
              nameOf(i.location_id),
              t(`capex.items.goneWords.${i.gone_reason}`),
              day(i.gone_on!),
              i.cost_pence,
              i.sold_pence,
              i.result_pence,
            ]),
          },
        ]
      : []),
  ];
}
