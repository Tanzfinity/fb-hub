import "server-only";
import { getTranslations } from "next-intl/server";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-table";
import Link from "@/components/ui/link";
import { ActionRow, FactRows, OpenRows } from "@/components/ui/open-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { formatDate, formatDateTime, isoToLondonLocal } from "@/core/time";
import { cn } from "@/lib/utils";
import { checkBill, costOf, differences, quantityWords, unitPrice } from "../bill-check";
import { checkLineOf, type BilledLine, type OpenBill } from "../bill-load";
import { formatMonth, monthOf } from "../months";
import { DecideForm } from "./bill-check-forms";

const RED = "text-(--danger-text)";

/** Every line as it was ordered, as it arrived and as it is billed. */
export async function OrderedArrivedBilled({
  bill,
  action,
}: {
  bill: OpenBill;
  action?: React.ReactNode;
}) {
  const t = await getTranslations("finance.bills.check");
  const tu = await getTranslations("stock.units");
  const { lines, total, least } = checkBill(bill.lines.map(checkLineOf));
  const rest = bill.net_pence - total.billed;
  const unit = (l: BilledLine) => tu(l.unit as "kg");
  const cells = bill.lines.map((l, i) => {
    const c = lines[i];
    return {
      l,
      ordered: l.quantities[0] === null ? null : `${quantityWords(l.quantities[0])} ${unit(l)}`,
      arrived: `${quantityWords(l.quantities[1])} ${unit(l)}`,
      billed: `${quantityWords(l.quantities[2])} ${unit(l)}`,
      price: unitPrice(l.prices[0]),
      billedPrice: unitPrice(l.prices[1]),
      short: l.short_pence > 0,
      dearer: l.price_pence > 0,
      difference: c?.difference ?? 0,
    };
  });
  const totals = [
    total.ordered === null ? "–" : formatPence(total.ordered),
    formatPence(total.arrived),
    formatPence(total.billed),
  ];
  const count = bill.deliveries
    .map((d) =>
      [
        d.ordered_on && t("orderOf", { day: formatDate(d.ordered_on) }),
        t(d.ordered_on ? "deliveryOf" : "deliveryOnly", { when: formatDateTime(d.at) }),
      ]
        .filter(Boolean)
        .join(", "),
    )
    .join("; ");
  return (
    <TintBox heading="h2" tone="peach" title={t("title")} action={action}>
      <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm">{count}</p>
      <div className="px-2 pb-2 max-md:hidden">
        <TableScroll label={t("title")}>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>{t("col.item")}</TableHead>
                {(["ordered", "arrived", "billed", "difference"] as const).map((k) => (
                  <TableHead key={k} className="text-right">
                    {t(`col.${k}`)}
                  </TableHead>
                ))}
              </tr>
            </TableHeader>
            <tbody>
              {cells.map((c) => (
                <TableRow key={c.l.line_id}>
                  <TableCell className="font-semibold">{c.l.name}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {c.ordered ? (
                      <>
                        {c.ordered}
                        <span className="text-muted-foreground block text-sm">{c.price}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground text-sm">
                        {t("noOrder")}
                        <span className="block">{t("usual", { price: c.price })}</span>
                      </span>
                    )}
                  </TableCell>
                  <TableCell className={cn("text-right tabular-nums", c.short && RED)}>
                    {c.arrived}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {c.billed}
                    <span className={cn("text-muted-foreground block text-sm", c.dearer && RED)}>
                      {c.billedPrice}
                    </span>
                  </TableCell>
                  <TableCell
                    className={cn(
                      "text-right font-bold tabular-nums",
                      c.difference > 0 ? RED : c.difference === 0 && "text-success",
                    )}
                  >
                    {formatPence(c.difference)}
                  </TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="font-bold">{t("total")}</TableCell>
                {totals.map((v, i) => (
                  <TableCell key={i} className="text-right font-bold tabular-nums">
                    {v}
                  </TableCell>
                ))}
                <TableCell className="text-right font-bold tabular-nums">
                  {formatPence(total.difference)}
                </TableCell>
              </TableRow>
            </tbody>
          </Table>
        </TableScroll>
      </div>
      <ul className="divide-border border-border divide-y border-t md:hidden">
        {cells.map((c) => (
          <li key={c.l.line_id} className="flex items-start justify-between gap-4 px-5 py-3">
            <div className="min-w-0">
              <p className="font-semibold break-words">{c.l.name}</p>
              <p className="text-muted-foreground text-sm">
                {c.ordered
                  ? t("orderedWords", { quantity: c.ordered, price: c.price })
                  : t("usualWords", { price: c.price })}
              </p>
              <p className={cn("text-muted-foreground text-sm", c.short && RED)}>
                {t("arrivedWords", { quantity: c.arrived })}
              </p>
              <p className={cn("text-muted-foreground text-sm", c.dearer && RED)}>
                {t("billedWords", { quantity: c.billed, price: c.billedPrice })}
              </p>
            </div>
            <span
              className={cn(
                "shrink-0 font-bold tabular-nums",
                c.difference > 0 ? RED : c.difference === 0 && "text-success",
              )}
            >
              {formatPence(c.difference)}
            </span>
          </li>
        ))}
        <li className="flex justify-between gap-4 px-5 py-3 font-bold">
          <span>{t("totalBilled")}</span>
          <span className="tabular-nums">{formatPence(total.billed)}</span>
        </li>
      </ul>
      {rest > 0 ? (
        <p className="border-border border-t px-5 py-3">
          {t("rest", { amount: formatPence(rest) })}
        </p>
      ) : null}
      {least > bill.net_pence ? (
        <p role="status" className={cn("border-border border-t px-5 py-3 font-semibold", RED)}>
          {t("linesOver", { lines: formatPence(least), bill: formatPence(bill.net_pence) })}
        </p>
      ) : null}
    </TintBox>
  );
}

/** One row for each amount that is billed too much, with what can be done about it. */
export async function WhatToDo({
  bill,
  orgSlug,
  base,
  askOver,
  mayDecide,
  mayCost,
}: {
  bill: OpenBill;
  orgSlug: string;
  /** The page of all bills. */
  base: string;
  askOver: number;
  mayDecide: boolean;
  mayCost: boolean;
}) {
  const found = differences(bill.lines, askOver);
  if (!found.length) return null;
  const t = await getTranslations("finance.bills.check");
  const tu = await getTranslations("stock.units");
  return (
    <TintBox heading="h2" tone="cream" title={t("todo")}>
      <OpenRows>
        {found.map(({ line: l, part, pence, claim }) => {
          const unit = tu(l.unit as "kg");
          const missing = quantityWords(
            Math.round((Number(l.quantities[2]) - Number(l.quantities[1])) * 1000) / 1000,
          );
          const state = claim?.dropped
            ? t("isDropped", { reason: claim.dropped })
            : claim?.joined
              ? null
              : claim
                ? t("isAsked", { day: formatDate(claim.asked_on!) })
                : part === "price" && l.decision === "accept"
                  ? t("isAccepted")
                  : null;
          return (
            <ActionRow
              key={`${l.line_id}-${part}`}
              phoneFit
              title={
                part === "short"
                  ? t("short", { quantity: `${missing} ${unit}`, item: l.name })
                  : t(l.by_order ? "dearer" : "dearerUsual", {
                      item: l.name,
                      price: unitPrice(l.prices[1]),
                      was: unitPrice(l.prices[0]),
                      unit,
                    })
              }
              meta={
                <>
                  {t(part === "short" ? "shortMeta" : "dearerMeta", { amount: formatPence(pence) })}
                  {state ? <span className="text-foreground block">{state}</span> : null}
                  {claim?.joined ? (
                    <Link
                      href={`${base}/${claim.joined}`}
                      className="text-accent-text inline-flex min-h-11 items-center font-bold underline-offset-4 hover:underline"
                    >
                      {t("isJoined")}
                    </Link>
                  ) : null}
                </>
              }
            >
              {mayDecide && !claim?.joined ? (
                <DecideForm
                  // Closes a half-typed reason when something was saved.
                  key={bill.seen}
                  orgSlug={orgSlug}
                  bill={{ id: bill.id, seen: bill.seen }}
                  difference={{ line: l, part, pence, claim }}
                  mayCost={mayCost}
                />
              ) : null}
            </ActionRow>
          );
        })}
      </OpenRows>
    </TintBox>
  );
}

/** Where the bill counts, what is still to come back, and what there is to pay. */
export async function WhatItDoes({ bill }: { bill: OpenBill }) {
  const t = await getTranslations("finance.bills.check");
  const cost = bill.counted ? costOf(bill.net_pence, bill.lines) : bill.net_pence;
  const months = new Set(bill.deliveries.map((d) => monthOf(isoToLondonLocal(d.at).slice(0, 10))));
  const month = bill.repair
    ? bill.repair.counts_in
    : bill.counted
      ? months.size === 1 && !bill.late.length
        ? [...months][0]
        : null
      : bill.from_month === bill.to_month
        ? bill.from_month
        : null;
  const asked = bill.lines
    .flatMap((l) => l.claims)
    .filter((c) => !c.dropped && !c.joined)
    .reduce((sum, c) => sum + c.pence, 0);
  const label = (words: string, note?: string) => (
    <>
      <span className="font-semibold">{words}</span>
      {note ? <span className="text-muted-foreground block text-sm">{note}</span> : null}
    </>
  );
  return (
    <TintBox heading="h2" tone="mauve" title={t("does")}>
      <FactRows
        phoneFit
        facts={[
          {
            label: label(
              month ? t("cost", { month: formatMonth(month) }) : t("costMonths"),
              bill.repair
                ? bill.repair.estimate_pence
                  ? t("costRepair", { amount: formatPence(bill.repair.estimate_pence) })
                  : undefined
                : bill.counted
                  ? t("costNote")
                  : t("costBill"),
            ),
            value: formatPence(cost),
          },
          ...bill.late.map((l) => ({
            label: label(
              t("late", { month: formatMonth(l.month) }),
              t("lateNote", { month: formatMonth(l.delivered_in) }),
            ),
            value: formatPence(l.pence),
          })),
          asked > 0 && {
            label: label(t("askedFor"), t("askedNote")),
            value: formatPence(asked),
          },
          {
            label: label(t("toPay"), bill.vat_pence ? t("withVat") : undefined),
            value: formatPence(bill.left_pence ?? bill.net_pence + bill.vat_pence),
          },
        ]}
      />
    </TintBox>
  );
}
