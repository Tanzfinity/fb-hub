import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { cn } from "@/lib/utils";
import { yearName } from "../budget";
import { changeOf, inThousands, thousands, wholePounds, type BudgetRow } from "../budget-table";
import { formatMonth } from "../months";
import { amountWords, formatShare, type Say } from "../pl-words";
import { isPartial, type Cell } from "../profit-loss";

export type YearBefore = {
  rows: Pick<BudgetRow, "key" | "kind" | "year">[];
  /** The year has not ended: its figures are of the months so far. */
  soFar: boolean;
} | null;

const SHORT = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
export const groupName = (t: Say, key: string) =>
  key.startsWith("sales_") ? t(`lines.${key}`) : t(`pl.rows.${key}`);
export const signedShare = (tenths: number) =>
  `${tenths > 0 ? "+" : tenths < 0 ? "\u2212" : ""}${Math.abs(tenths).toFixed(1)}%`;
const cellWords = (t: Say, c: Cell) =>
  c.pence === null && c.word !== "hidden" ? t("budgets.table.notFilled") : amountWords(t, c);

/** Picture 6: every group by month and for the year, beside the year before. On a phone each group opens to its months. */
export async function BudgetTable({
  yearStart,
  months,
  rows,
  before,
}: {
  yearStart: string;
  months: string[];
  rows: BudgetRow[];
  before: { label: string; soFar: boolean; view: Promise<YearBefore> } | null;
}) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const big = inThousands(rows.find((r) => r.key === "sales")?.year.pence ?? null);
  const short = (c: Cell) =>
    c.pence === null
      ? c.word === "hidden"
        ? t("pl.words.hidden")
        : t("budgets.table.empty")
      : big
        ? thousands(c.pence, t("budgets.table.under"))
        : wholePounds(c.pence, t("budgets.table.underPound"));
  const head = "bg-table-head px-1.5 py-2 text-right text-sm font-semibold whitespace-nowrap";
  const number = "px-1.5 py-2.5 text-right align-top text-sm tabular-nums";
  const tint = (r: BudgetRow) =>
    r.kind === "profit"
      ? "bg-box-mauve font-bold"
      : r.kind === "total"
        ? "bg-surface-muted font-bold"
        : "";
  return (
    <TintBox
      id="months"
      heading="h2"
      tone="mauve"
      title={t("budgets.table.title")}
      description={
        big || before?.soFar ? (
          <>
            {/* The phone layout has them to the penny. */}
            {big ? <span className="max-md:hidden">{t("budgets.table.roundNote")} </span> : null}
            {before?.soFar ? (
              t("budgets.table.soFarNote", { year: before.label })
            ) : (
              <span className="md:hidden">{t("budgets.table.phoneNote")}</span>
            )}
          </>
        ) : undefined
      }
    >
      <TableScroll
        label={t("budgets.table.scroll")}
        className="rounded-b-(--radius-box) max-md:hidden"
      >
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th
                scope="col"
                className={cn(head, "bg-table-head sticky left-0 z-10 pl-5 text-left")}
              >
                {t(big ? "budgets.table.thousands" : "budgets.table.pounds")}
              </th>
              {months.map((m) => (
                <th key={m} scope="col" className={head}>
                  <abbr title={formatMonth(m)} className="no-underline">
                    {SHORT.format(new Date(`${m}T00:00:00Z`))}
                  </abbr>
                </th>
              ))}
              <th scope="col" className={cn(head, before ? "pl-3" : "pr-5 pl-3")}>
                {yearName(yearStart)}
              </th>
              {before ? (
                <th scope="col" className={cn(head, before.soFar && "pr-5", "pl-3")}>
                  {before.soFar ? t("budgets.table.soFar", { year: before.label }) : before.label}
                </th>
              ) : null}
              {before && !before.soFar ? (
                <th scope="col" className={cn(head, "pr-5 pl-3")}>
                  {t("budgets.table.change")}
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} data-budget={r.key} className={cn("border-border border-t", tint(r))}>
                <th
                  scope="row"
                  className={cn(
                    "sticky left-0 z-10 min-w-36 py-2.5 pr-2 pl-5 text-left align-top text-[15px]",
                    r.kind === "line" ? "bg-surface font-normal" : cn(tint(r), "font-bold"),
                  )}
                >
                  {groupName(t, r.key)}
                </th>
                {r.months.map((c, i) => (
                  <td key={months[i]} className={number}>
                    {short(c)}
                  </td>
                ))}
                <td className={cn(number, "font-bold", before ? "pl-3" : "pr-5 pl-3")}>
                  {short(r.year)}
                  <Margin t={t} row={r} />
                </td>
                {before ? (
                  <Suspense fallback={<td className={number}>{t("pl.loading")}</td>}>
                    <Earlier t={t} row={r} before={before} short={short} className={number} />
                  </Suspense>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <div className="md:hidden">
        <OpenRows>
          {rows.map((r) => (
            <OpenRow
              key={r.key}
              flush
              phoneFit
              title={groupName(t, r.key)}
              word={cellWords(t, r.year)}
              meta={
                <>
                  {r.kind === "profit" && r.year.margin === "known" ? (
                    <span className="block">
                      {t("pl.margins.ebitda")}: {formatShare(r.year.marginBp!)}
                    </span>
                  ) : null}
                  {before ? (
                    <Suspense fallback={t("pl.loading")}>
                      <PhoneEarlier t={t} row={r} before={before} />
                    </Suspense>
                  ) : null}
                </>
              }
            >
              <FactRows
                phoneFit
                facts={r.months.map((c, i) => ({
                  label: formatMonth(months[i]),
                  value: cellWords(t, c),
                }))}
              />
            </OpenRow>
          ))}
        </OpenRows>
      </div>
    </TintBox>
  );
}

function Margin({ t, row }: { t: Say; row: BudgetRow }) {
  if (row.kind !== "profit" || row.year.margin !== "known") return null;
  return (
    <span className="block text-sm font-normal whitespace-nowrap">
      {t("budgets.figures.ofSales", { share: formatShare(row.year.marginBp!) })}
    </span>
  );
}

type Beside = {
  t: Say;
  row: BudgetRow;
  before: { label: string; soFar: boolean; view: Promise<YearBefore> };
};

async function Earlier({
  t,
  row,
  before,
  short,
  className,
}: Beside & { short: (c: Cell) => string; className: string }) {
  const view = await before.view;
  const then = view?.rows.find((r) => r.key === row.key)?.year;
  // Without all of the stock used the year before is too good to go by.
  const partial = then != null && isPartial(then);
  const change = partial ? null : changeOf(row.year.pence, then?.pence ?? null);
  const quiet = "text-muted-foreground font-normal";
  return (
    <>
      <td className={cn(className, quiet, "pl-3", before.soFar && "pr-5")}>
        {!view
          ? t("pl.failed")
          : !then
            ? t("pl.none")
            : then.pence === null
              ? amountWords(t, then)
              : short(then)}
      </td>
      {before.soFar ? null : (
        <td className={cn(className, quiet, "pr-5 pl-3")}>
          {change !== null
            ? signedShare(change)
            : then?.word === "hidden" || row.year.word === "hidden"
              ? t("pl.words.hidden")
              : t(partial ? "pl.budget.notCompared" : "pl.marginWords.no_sales")}
        </td>
      )}
    </>
  );
}

async function PhoneEarlier({ t, row, before }: Beside) {
  const view = await before.view;
  const then = view?.rows.find((r) => r.key === row.key)?.year;
  const change =
    before.soFar || (then && isPartial(then))
      ? null
      : changeOf(row.year.pence, then?.pence ?? null);
  const amount = !view ? t("pl.failed") : then ? amountWords(t, then) : t("pl.none");
  return (
    <>
      {t(before.soFar ? "budgets.table.phoneSoFar" : "budgets.table.phoneBefore", {
        year: before.label,
        amount,
      })}
      {change === null ? "" : ` (${signedShare(change)})`}
    </>
  );
}
