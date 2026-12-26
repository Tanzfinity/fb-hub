import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { FactRows } from "@/components/ui/open-row";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import { cn } from "@/lib/utils";
import {
  amountWords,
  howShare,
  howWords,
  marginName,
  rowName,
  rowNotes,
  shareWords,
  termName,
  type Say,
} from "../pl-words";
import { extraRows, findRow, type PlRow, type PlSection, type PlView } from "../profit-loss";

/** The same view a year before: null when it did not load. Never waited for by the rest of the page. */
export type Before = Promise<PlView | null>;
type Group = { key: PlSection | "parts"; heading?: string; rows: PlRow[] };

const NAME = "px-5 py-2.5 text-left max-md:p-0";
const NUMBER = "px-3 py-2.5 text-right align-top tabular-nums max-md:p-0";
/** On a phone each row is a small grid: the name beside its amount, the year before under them. */
const ROW =
  "border-border max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,auto)] max-md:gap-x-4 max-md:gap-y-0.5 max-md:border-t max-md:px-5 max-md:py-2.5 md:[&>*]:border-t md:[&>*]:border-border";
const STRONG = new Set(["ebitda", "netProfit"]);
const tint = (row: PlRow) =>
  STRONG.has(row.key) ? "bg-box-mauve" : row.kind === "line" ? "" : "bg-surface-muted";

/**
 * One table for a computer and a phone. It keeps its roles when a phone lays the rows out as a list, so a screen reader
 * still reads rows and columns.
 */
export async function ProfitLossTable({
  id,
  title,
  description,
  tone,
  period,
  beforePeriod,
  view,
  before,
  groups,
  several,
}: {
  id: string;
  title: string;
  description?: string;
  tone: BoxTone;
  /** "November 2026" */
  period: string;
  beforePeriod: string;
  view: PlView;
  before: Before;
  groups: Group[];
  /** The page adds up more than one month. */
  several: boolean;
}) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const head = "bg-table-head px-3 py-2 text-right text-sm font-semibold";
  return (
    <TintBox id={id} heading="h2" tone={tone} title={title} description={description}>
      <table role="table" aria-label={title} className="w-full border-collapse max-md:block">
        <thead role="rowgroup" className="max-md:sr-only">
          <tr role="row">
            <th role="columnheader" scope="col" className={cn(head, "pl-5 text-left")}>
              {t("pl.line")}
            </th>
            <th role="columnheader" scope="col" className={head}>
              {period}
            </th>
            <th role="columnheader" scope="col" className={head}>
              {t("pl.ofSales")}
            </th>
            <th role="columnheader" scope="col" className={head}>
              {beforePeriod}
            </th>
            <th role="columnheader" scope="col" className={cn(head, "pr-5")}>
              <span className="sr-only">{t("pl.beforeShare", { period: beforePeriod })}</span>
              <span aria-hidden>{t("pl.ofSales")}</span>
            </th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.key} role="rowgroup" className="max-md:block">
            {g.heading ? (
              <tr role="row" className="border-border border-t max-md:block">
                <th
                  role="rowheader"
                  scope="rowgroup"
                  colSpan={5}
                  className="px-5 pt-4 pb-1.5 text-left font-bold max-md:block"
                >
                  {g.heading}
                </th>
              </tr>
            ) : null}
            {g.rows.map((row, i) => (
              <Rows
                key={row.key}
                t={t}
                row={row}
                view={view}
                before={before}
                beforePeriod={beforePeriod}
                several={several}
                extra={i === g.rows.length - 1 ? g.key : null}
              />
            ))}
            {g.rows.length === 0 ? (
              <Suspense fallback={null}>
                <Extra t={t} group={g.key} {...{ view, before, beforePeriod, several }} />
              </Suspense>
            ) : null}
          </tbody>
        ))}
      </table>
    </TintBox>
  );
}

type Shared = {
  t: Say;
  view: PlView;
  before: Before;
  beforePeriod: string;
  several: boolean;
};

function Rows({
  row,
  extra,
  ...shared
}: Shared & { row: PlRow; extra: PlSection | "parts" | null }) {
  const { t, view, before, beforePeriod, several } = shared;
  const share = row.kind === "profit";
  const name = rowName(t, row);
  const notes = rowNotes(t, row, several);
  const strong = row.kind !== "line";
  return (
    <>
      {/* Lines that only the year before had stand above the figure they belong to. */}
      {extra ? (
        <Suspense fallback={null}>
          <Extra group={extra} {...shared} />
        </Suspense>
      ) : null}
      <tr role="row" data-pl={row.key} className={cn(ROW, tint(row), strong && "font-bold")}>
        <th
          role="rowheader"
          scope="row"
          className={cn(
            NAME,
            "max-md:row-span-2 md:align-top",
            strong ? "font-bold" : "font-normal md:pl-9",
          )}
        >
          <span className="break-words">{name}</span>
          {notes.length ? (
            <span className="text-muted-foreground block max-w-2xl text-sm font-normal">
              {notes.join(" ")}
            </span>
          ) : null}
        </th>
        <td
          role="cell"
          className={cn(
            NUMBER,
            "font-semibold",
            strong && "font-bold",
            STRONG.has(row.key) && "text-lg max-md:text-base",
          )}
        >
          {amountWords(t, row.cell)}
        </td>
        <td role="cell" className={cn(NUMBER, "max-md:col-start-2 max-md:text-sm")}>
          {share ? (
            <span className="text-muted-foreground text-sm font-normal md:sr-only">
              {marginName(t, row)}{" "}
            </span>
          ) : null}
          {shareWords(t, row.cell)}
          {share ? null : <span className="md:hidden"> {t("pl.ofSalesShort")}</span>}
        </td>
        <Suspense fallback={<BeforeWords period={beforePeriod} amount={t("pl.loading")} />}>
          <BeforeCells t={t} name={row.key} before={before} period={beforePeriod} />
        </Suspense>
      </tr>
      {row.terms ? (
        <tr role="row" className={cn("max-md:block", tint(row))}>
          <td role="cell" colSpan={5} className="max-md:block">
            <How t={t} row={row} view={view} name={name} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function BeforeWords({
  period,
  amount,
  share = "",
}: {
  period: string;
  amount: string;
  share?: string;
}) {
  const quiet = "text-muted-foreground font-normal max-md:text-sm";
  return (
    <>
      <td role="cell" className={cn(NUMBER, quiet, "max-md:text-left")}>
        <span className="md:hidden">{period}: </span>
        {amount}
      </td>
      <td role="cell" className={cn(NUMBER, quiet, "md:pr-5")}>
        {share || <span className="sr-only">{amount}</span>}
      </td>
    </>
  );
}

async function BeforeCells({
  t,
  name,
  before,
  period,
}: {
  t: Say;
  name: string;
  before: Before;
  period: string;
}) {
  const view = await before;
  if (!view) return <BeforeWords period={period} amount={t("pl.failed")} />;
  const row = findRow(view, name);
  if (!row) return <BeforeWords period={period} amount={t("pl.none")} />;
  return (
    <BeforeWords
      period={period}
      amount={amountWords(t, row.cell)}
      share={shareWords(t, row.cell)}
    />
  );
}

/** What the year before had and this one has not, so its total never holds a line that is not there. */
async function Extra({
  t,
  group,
  view,
  before,
  beforePeriod,
}: Shared & { group: PlSection | "parts" }) {
  const other = await before;
  if (!other) return null;
  return extraRows(view, other, group).map((row) => (
    <tr key={row.key} role="row" data-pl={row.key} className={ROW}>
      <th
        role="rowheader"
        scope="row"
        className={cn(NAME, "font-normal max-md:row-span-2 md:pl-9 md:align-top")}
      >
        {rowName(t, row)}
      </th>
      <td role="cell" className={NUMBER}>
        {t("pl.none")}
      </td>
      <td role="cell" className={cn(NUMBER, "max-md:col-start-2")}>
        <span className="sr-only">{t("pl.none")}</span>
      </td>
      <BeforeWords
        period={beforePeriod}
        amount={amountWords(t, row.cell)}
        share={shareWords(t, row.cell)}
      />
    </tr>
  ));
}

/** The parts of a profit and its margin, from the same amounts as the rows. */
function How({ t, row, view, name }: { t: Say; row: PlRow; view: PlView; name: string }) {
  const own = row.terms!.find((x) => x.key === "sales")?.cell;
  const sales = own ?? findRow(view, "sales")!.cell;
  return (
    <details className="group">
      <summary className="text-accent-text flex min-h-11 cursor-pointer list-none items-center px-5 text-sm font-semibold underline-offset-4 group-open:underline hover:underline focus-visible:outline-offset-[-3px] print:hidden [&::-webkit-details-marker]:hidden">
        {t("pl.how.title")}
        <span className="sr-only">: {name}</span>
      </summary>
      <div className="bg-surface border-border border-t pt-3 pb-4 font-normal">
        <p className="max-w-3xl px-5 pb-3">{howWords(t, row)}</p>
        <FactRows
          phoneFit
          className="max-w-3xl border-b"
          facts={[
            ...row.terms!.map((x, i) => ({
              label:
                i === 0
                  ? termName(t, x)
                  : t(x.sign === 1 ? "pl.how.plus" : "pl.how.less", { name: termName(t, x) }),
              value: amountWords(t, x.cell),
            })),
            { label: name, value: amountWords(t, row.cell) },
          ]}
        />
        <p className="max-w-3xl px-5 pt-3">{howShare(t, row, sales)}</p>
      </div>
    </details>
  );
}
