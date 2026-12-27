import { Fragment, Suspense } from "react";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { FactRows } from "@/components/ui/open-row";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import { cn } from "@/lib/utils";
import {
  amountWords,
  emptyWords,
  differenceOf,
  formatShare,
  howShare,
  howWords,
  marginName,
  noneWords,
  planWord,
  rowName,
  rowNotes,
  shareWords,
  termName,
  type Say,
} from "../pl-words";
import {
  findRow,
  lateRows,
  type PlRow,
  type PlSection,
  type PlView,
  type ShownRow,
} from "../profit-loss";

/** The same view a year before: null when it did not load. Never waited for by the rest of the page. */
export type Before = Promise<PlView | null>;
/** The approved budget of the same months; null: there is none, and the table has no columns for it. */
export type Plan = PlView | null;
/** `rows`: from shownRows(), with what only the budget has. What only the year before has is put in its place when it arrives. */
type Group = { key: PlSection | "parts"; heading?: string; rows: ShownRow[] };

const NAME = "px-5 py-2.5 text-left max-md:p-0";
const NUMBER = "px-3 py-2.5 text-right align-top tabular-nums max-md:p-0";
/** On a phone a row is three short lines: the name with its amount, the share of sales, and the year before. */
const ROW =
  "max-md:flex max-md:flex-wrap max-md:gap-x-3 max-md:gap-y-0.5 max-md:border-t max-md:border-border max-md:px-5 max-md:py-2.5 md:[&>*]:border-t md:[&>*]:border-border";
/** The name takes what the amount leaves; the share stands under both. */
const PHONE_NAME = "max-md:min-w-0 max-md:flex-[1_1_50%]";
const PHONE_SHARE = "max-md:basis-full max-md:text-left max-md:text-sm";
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
  plan,
  groups,
  several,
  gross,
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
  plan: Plan;
  groups: Group[];
  /** The page adds up more than one month. */
  several: boolean;
  /** How the gross profit is worked out, for the month on show. */
  gross?: string;
}) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const head = "bg-table-head px-3 py-2 text-right text-sm font-semibold";
  return (
    <TintBox id={id} heading="h2" tone={tone} title={title} description={description}>
      <div className="overflow-hidden rounded-b-(--radius-box)">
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
              {plan ? (
                <>
                  <th role="columnheader" scope="col" className={head}>
                    {t("pl.budget.column")}
                  </th>
                  {view.open ? null : (
                    <th role="columnheader" scope="col" className={head}>
                      {t("pl.budget.difference")}
                    </th>
                  )}
                </>
              ) : null}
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
              {g.heading && g.rows.some((r) => r.row.kind === "line") ? (
                <Heading span={spanOf(view, plan)}>{g.heading}</Heading>
              ) : null}
              {g.rows.map(({ row, own }) => (
                <Fragment key={row.key}>
                  {row.kind === "line" ? null : (
                    <Late {...{ t, view, before, plan, group: g, figure: row.key }} />
                  )}
                  {own ? (
                    <Rows {...{ t, row, view, before, plan, several, gross }} />
                  ) : (
                    <OnlyBeside {...{ t, row, view, before, plan }} />
                  )}
                </Fragment>
              ))}
              <Late {...{ t, view, before, plan, group: g, figure: null }} />
            </tbody>
          ))}
        </table>
      </div>
    </TintBox>
  );
}

/** The columns: the budget has two, and one in a month that isn't over. */
const spanOf = (view: PlView, plan: Plan) => (plan ? (view.open ? 6 : 7) : 5);

type Shared = { t: Say; view: PlView; before: Before; plan: Plan };

function Heading({ span, children }: { span: number; children: React.ReactNode }) {
  return (
    <tr role="row" className="border-border border-t max-md:block">
      <th
        role="rowheader"
        scope="rowgroup"
        colSpan={span}
        className="px-5 pt-4 pb-1.5 text-left font-bold max-md:block"
      >
        {children}
      </th>
    </tr>
  );
}

function Rows({
  row,
  several,
  gross,
  ...shared
}: Shared & { row: PlRow; several: boolean; gross?: string }) {
  const { t, view, before, plan } = shared;
  const share = row.kind === "profit";
  const name = rowName(t, row);
  const notes = rowNotes(t, row, several);
  const strong = row.kind !== "line";
  return (
    <>
      <tr role="row" data-pl={row.key} className={cn(ROW, tint(row), strong && "font-bold")}>
        <th
          role="rowheader"
          scope="row"
          className={cn(
            NAME,
            PHONE_NAME,
            "md:align-top",
            strong ? "font-bold" : "font-normal md:pl-9",
          )}
        >
          {gross && row.key === "grossProfit" ? (
            <Link
              href={gross}
              title={t("gross.open")}
              className="text-accent-text relative break-words before:absolute before:-inset-x-2 before:-inset-y-2.5 hover:underline"
            >
              {name}
            </Link>
          ) : (
            <span className="break-words">{name}</span>
          )}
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
        <td role="cell" className={cn(NUMBER, PHONE_SHARE)}>
          {share || row.cell.margin !== "known" ? (
            <span className="text-muted-foreground text-sm font-normal md:sr-only">
              {share ? marginName(t, row) : t("pl.ofSales")}{" "}
            </span>
          ) : null}
          {shareWords(t, row.cell)}
          {share || row.cell.margin !== "known" ? null : (
            <span className="md:hidden"> {t("pl.ofSalesShort")}</span>
          )}
        </td>
        {plan ? <PlanCells t={t} view={view} now={row.cell} of={row} plan={plan} /> : null}
        <Suspense
          fallback={<BeforeWords yearBefore={t("pl.yearBefore")} amount={t("pl.loading")} />}
        >
          <BeforeCells t={t} of={row} before={before} />
        </Suspense>
      </tr>
      {row.terms ? (
        <tr role="row" className={cn("max-md:block", tint(row))}>
          <td role="cell" colSpan={spanOf(view, plan)} className="max-md:block">
            <How t={t} row={row} view={view} name={name} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** The budget, and the amount less the budget with better or worse in words. */
function PlanCells({
  t,
  view,
  now,
  of,
  plan,
}: {
  t: Say;
  view: PlView;
  /** null: only the budget has the line. */
  now: PlRow["cell"] | null;
  of: PlRow;
  plan: PlView;
}) {
  const cell = findRow(plan, of.key)?.cell;
  const amount = planWord(t, cell);
  const less = view.open ? null : differenceOf(t, view, now, plan, of);
  return (
    <>
      <td
        role="cell"
        className={cn(NUMBER, "font-normal max-md:basis-full max-md:text-left max-md:text-sm")}
      >
        <span className="md:hidden">{t("pl.budget.column")}: </span>
        {amount}
        {of.kind === "profit" && cell?.margin === "known" ? (
          <span className="text-muted-foreground text-sm md:block">
            {" "}
            {t("budgets.figures.ofSales", { share: formatShare(cell.marginBp!) })}
          </span>
        ) : null}
      </td>
      {less ? (
        <td
          role="cell"
          className={cn(NUMBER, "font-normal max-md:basis-full max-md:text-left max-md:text-sm")}
        >
          <span className="md:hidden">{t("pl.budget.difference")}: </span>
          {less.tone || less.pence === 0 ? (
            <span
              className={cn(
                "whitespace-nowrap",
                less.tone === "good" && "text-success font-semibold",
                less.tone === "bad" && "font-semibold text-(--danger-text)",
              )}
            >
              {less.verdict}
            </span>
          ) : (
            <span className="whitespace-nowrap">{less.words}</span>
          )}
          {less.tone || less.pence === 0 || less.verdict === less.words ? null : (
            <span
              className={cn(
                "text-muted-foreground text-sm md:block",
                less.pence === null
                  ? "max-md:block md:ml-auto md:max-w-56 md:min-w-44"
                  : "whitespace-nowrap",
              )}
            >
              {" "}
              {less.verdict}
            </span>
          )}
        </td>
      ) : null}
    </>
  );
}

function BeforeWords({
  yearBefore,
  amount,
  share = "",
}: {
  yearBefore: string;
  amount: string;
  share?: string;
}) {
  const quiet = "text-muted-foreground font-normal max-md:text-sm";
  return (
    <>
      <td role="cell" className={cn(NUMBER, quiet, "max-md:text-left")}>
        <span className="md:hidden">{yearBefore}: </span>
        {amount}
      </td>
      <td role="cell" className={cn(NUMBER, quiet, "md:pr-5")}>
        {share || <span className="sr-only">{amount}</span>}
      </td>
    </>
  );
}

async function BeforeCells({ t, of, before }: { t: Say; of: PlRow; before: Before }) {
  const view = await before;
  if (!view) return <BeforeWords yearBefore={t("pl.yearBefore")} amount={t("pl.failed")} />;
  const row = findRow(view, of.key);
  if (!row)
    return (
      <BeforeWords
        yearBefore={t("pl.yearBefore")}
        amount={noneWords(t, of.kind)}
        share={t("pl.marginWords.no_sales")}
      />
    );
  return (
    <BeforeWords
      yearBefore={t("pl.yearBefore")}
      amount={amountWords(t, row.cell)}
      share={shareWords(t, row.cell)}
    />
  );
}

/** What only the year before had, above the figure it belongs to: not waited for, and never left out. */
function Late(props: Shared & { group: Group; figure: string | null }) {
  return (
    <Suspense fallback={null}>
      <LateRows {...props} />
    </Suspense>
  );
}
async function LateRows({
  group,
  figure,
  ...shared
}: Shared & { group: Group; figure: string | null }) {
  const then = await shared.before;
  const rows = then ? lateRows(group.rows, then, group.key, figure) : [];
  // The first lines of their kind bring the heading.
  const first =
    group.heading &&
    rows.some((r) => r.kind === "line") &&
    !group.rows.some((r) => r.row.kind === "line");
  return (
    <>
      {first ? <Heading span={spanOf(shared.view, shared.plan)}>{group.heading}</Heading> : null}
      {rows.map((row) => (
        <OnlyBeside key={row.key} row={row} {...shared} />
      ))}
    </>
  );
}

/** A row that only the budget or the year before has. */
function OnlyBeside({ t, row, view, before, plan }: Shared & { row: PlRow }) {
  const strong = row.kind !== "line";
  return (
    <tr role="row" data-pl={row.key} className={cn(ROW, tint(row))}>
      <th
        role="rowheader"
        scope="row"
        className={cn(
          NAME,
          PHONE_NAME,
          "md:align-top",
          strong ? "font-bold" : "font-normal md:pl-9",
        )}
      >
        {rowName(t, row)}
      </th>
      <td role="cell" className={NUMBER}>
        {emptyWords(t, row, plan)}
      </td>
      <td role="cell" className={cn(NUMBER, "max-md:sr-only")}>
        {t("pl.marginWords.no_sales")}
      </td>
      {plan ? <PlanCells t={t} view={view} now={null} of={row} plan={plan} /> : null}
      <Suspense fallback={<BeforeWords yearBefore={t("pl.yearBefore")} amount={t("pl.loading")} />}>
        <BeforeCells t={t} of={row} before={before} />
      </Suspense>
    </tr>
  );
}

/** The parts of a profit and its margin, from the same amounts as the rows. */
function How({ t, row, view, name }: { t: Say; row: PlRow; view: PlView; name: string }) {
  const own = row.terms!.find((x) => x.key === "sales")?.cell;
  const sales = own ?? findRow(view, "sales")!.cell;
  return (
    <details className="group">
      <summary className="text-accent-text flex min-h-11 cursor-pointer list-none items-center px-5 text-sm font-semibold underline-offset-4 group-open:underline hover:underline focus-visible:outline-offset-[-3px] md:min-h-8 md:pb-1.5 print:hidden [&::-webkit-details-marker]:hidden">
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
