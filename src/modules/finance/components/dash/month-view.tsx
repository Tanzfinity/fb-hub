import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Alert, Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, type Workspace } from "@/core/tenancy";
import { loadBudgets } from "../../budget-load";
import {
  againstWords,
  cellPounds,
  changesOf,
  pounds,
  salesTo,
  signedPounds,
} from "../../dash-words";
import type { Picture } from "../../month-picture";
import { groupOf } from "../../overview";
import { loadPicture } from "../../picture-load";
import { formatShare, type Say } from "../../pl-words";
import { wagesByDay } from "../../story";
import { misplaced, PARTS } from "../../profit-loss";
import type { FinanceSetup } from "../../setup";
import { FigureTable, type FigureCell } from "../figure-table";
import { HiddenWhy } from "../hidden-why";
import { ProfitChanges } from "./profit-changes";
import { NeedsYou } from "./needs";
import { Trend } from "./trend";

export type ViewProps = {
  ws: Workspace;
  setup: FinanceSetup;
  /** null: everything that the person covers. */
  place: string | null;
  month: string;
  /** This month. */
  now: string;
  base: string;
  /** The days ahead, which come from other modules. */
  ahead?: React.ReactNode;
};

const TextLink = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <p className="border-border border-t px-5 py-1">
    <Link
      href={href}
      className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
    >
      {children}
    </Link>
  </p>
);

/** The first screen of whoever runs one property: the month against its budget. */
export async function MonthView({ ws, setup, place, month, now, base, ahead }: ViewProps) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const [loaded, budgets] = await Promise.all([
    loadPicture(ws, setup, place, month, now),
    can(ws, "finance.approve_budget") ? loadBudgets(ws) : [],
  ]);
  // The head says that the month is being worked out.
  if (!loaded) return null;
  const { picture } = loaded;
  const at = place ?? "all";
  const query = `month=${month.slice(0, 7)}&property=${at}`;
  return (
    <div className="flex flex-col gap-5">
      {loaded.current ? null : <Alert tone="warning">{t("pl.stale")}</Alert>}
      <HiddenWhy t={t} views={[picture.now, picture.plan]} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)] lg:items-start">
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          <Changes
            {...{ t, picture, base, query }}
            byDay={!!loaded.soFar && salesTo(loaded.soFar) !== null}
          />
          <Suspense
            key={query}
            fallback={<Skeleton className="order-4 h-80 rounded-(--radius-box) lg:order-none" />}
          >
            <div className="order-4 min-w-0 lg:order-none">
              <Trend {...{ ws, setup, place, month, loaded }} />
            </div>
          </Suspense>
          <Departments {...{ t, picture, base, query }} />
        </div>
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          <div className="order-1 min-w-0 lg:order-none">
            <NeedsYou
              {...{ t, ws, setup, loaded, place, month, base, budgets }}
              open={month >= now}
            />
          </div>
          {ahead ? <div className="order-2 min-w-0 lg:order-none">{ahead}</div> : null}
        </div>
      </div>
    </div>
  );
}

function Changes({
  t,
  picture,
  base,
  query,
  byDay,
}: {
  t: Say;
  picture: Picture;
  base: string;
  query: string;
  byDay: boolean;
}) {
  const { now, plan, kind, atBudget, by } = picture;
  if (!plan)
    return (
      <TintBox
        className="order-3 lg:order-none"
        heading="h2"
        tone="mauve"
        raised
        title={t("dash.changes.title")}
      >
        <BoxBody>
          <p>{t("dash.changes.none")}</p>
        </BoxBody>
        <TextLink href={`${base}/budgets`}>{t("dash.changes.addBudget")}</TextLink>
        <TextLink href={`${base}/profit-and-loss?${query}`}>{t("dash.changes.open")}</TextLink>
      </TintBox>
    );
  const [ebitda, budget] = [groupOf(now, "ebitda"), groupOf(plan, "ebitda")];
  const difference =
    ebitda.pence !== null && budget.pence !== null && !ebitda.unentered.length
      ? againstWords(t, "ebitda", ebitda.pence - budget.pence)
      : null;
  const open = kind === "expected";
  return (
    <TintBox
      className="order-3 lg:order-none"
      heading="h2"
      tone="mauve"
      raised
      title={t("dash.changes.title")}
      count={t(open ? "dash.changes.soFar" : "dash.changes.month")}
    >
      <ProfitChanges
        label={t("dash.changes.title")}
        columns={[t("dash.changes.group"), t("dash.changes.change")]}
        rows={changesOf(now, plan).map((c) => ({
          key: c.key,
          name: t(`dash.groups.${c.key}`),
          pence: c.pence,
          words:
            c.pence !== null
              ? signedPounds(c.pence)
              : t(
                  c.now.word === "hidden" || groupOf(plan, c.key).word === "hidden"
                    ? "pl.words.hidden"
                    : c.now.unentered.length
                      ? "overview.against.unentered"
                      : "overview.against.unknown",
                ),
        }))}
      />
      <div className="border-border flex items-baseline justify-between gap-4 border-t px-5 py-3">
        <div className="min-w-0">
          <p className="font-semibold">{t(`dash.figure.ebitda.${kind}`)}</p>
          <p className="text-muted-foreground text-sm">
            {difference
              ? t("dash.changes.budget", { amount: cellPounds(t, budget), words: difference })
              : t("overview.budget", { amount: cellPounds(t, budget) })}
          </p>
        </div>
        <p className="font-bold tabular-nums">{cellPounds(t, ebitda)}</p>
      </div>
      {open ? (
        <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm">
          {[
            // Sales typed as one sum for the month have no days to go by.
            byDay && t(by === "weekdays" ? "dash.changes.byWeekdays" : "dash.changes.byDays"),
            atBudget.length
              ? t("dash.changes.atBudget", {
                  lines: atBudget.map((k) => t(`lines.${k}`)).join(", "),
                })
              : t("dash.changes.dates"),
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      ) : null}
      <TextLink href={`${base}/profit-and-loss?${query}`}>{t("dash.changes.open")}</TextLink>
    </TintBox>
  );
}

/** What each part of the business sold and earned. Shared costs belong to none of them. */
function Departments({
  t,
  picture,
  base,
  query,
}: {
  t: Say;
  picture: Picture;
  base: string;
  query: string;
}) {
  const { now, soFar, plan, kind } = picture;
  const term = (v: Picture["now"] | null, part: string, key: string) =>
    v?.parts.find((r) => r.key === part)?.terms?.find((x) => x.key === key)?.cell;
  const profit = (v: Picture["now"] | null, part: string) =>
    v?.parts.find((r) => r.key === part)?.cell;
  const parts = PARTS.filter(
    (p) => term(soFar, p, "sales") || profit(now, p) || (plan && profit(plan, p)),
  );
  if (!parts.length) return null;
  const diff = (
    a?: { pence: number | null; unentered: unknown[] },
    b?: { pence: number | null },
  ) =>
    (a && (a.pence === null || a.unentered.length)) || b?.pence === null || (!a && !b)
      ? null
      : (a?.pence ?? 0) - (b?.pence ?? 0);
  const against = (pence: number | null, hidden: boolean): FigureCell =>
    pence === null
      ? { value: t(hidden ? "pl.words.hidden" : "dash.departments.unlike"), tone: "quiet" }
      : {
          value: againstWords(t, "ebitda", pence),
          tone: Math.abs(pence) < 50 ? "quiet" : pence > 0 ? "good" : "bad",
        };
  const rows = parts.map((p) => {
    const elsewhere = plan && misplaced(now, plan, { key: p, kind: "profit" }).length > 0;
    // Pay typed for the whole month is not for part of its sales: then the share that is expected.
    const wages = term(wagesByDay(soFar, p) ? soFar : now, p, "wages");
    return {
      p,
      sales: term(soFar, p, "sales"),
      salesOff: plan ? diff(term(now, p, "sales"), term(plan, p, "sales")) : null,
      wages,
      off: plan && !elsewhere ? diff(profit(now, p), profit(plan, p)) : null,
      hidden:
        profit(now, p)?.word === "hidden" || (plan ? profit(plan, p)?.word === "hidden" : false),
    };
  });
  const total = (list: (number | null)[]) =>
    list.some((n) => n === null) ? null : list.reduce<number>((n, x) => n + x!, 0);
  const sales = groupOf(soFar, "sales");
  const wages = groupOf(wagesByDay(soFar) ? soFar : now, "wages");
  const share = (c?: { margin: string; marginBp: number | null; word: string }) =>
    !c
      ? "–"
      : c.margin === "known"
        ? formatShare(c.marginBp!)
        : t(c.word === "hidden" ? "pl.words.hidden" : `pl.marginWords.${c.margin}`);
  return (
    <TintBox
      className="order-5 lg:order-none"
      heading="h2"
      tone="cream"
      title={t("dash.departments.title")}
      count={kind === "actual" ? undefined : t("dash.departments.soFar")}
    >
      <FigureTable
        more
        label={t("dash.departments.title")}
        columns={[
          t("dash.departments.department"),
          t("dash.departments.sales"),
          ...(plan ? [t("dash.departments.against")] : []),
          t("dash.departments.wages"),
          ...(plan ? [t("dash.departments.profit")] : []),
        ]}
        rows={[
          ...rows.map((r) => ({
            key: r.p,
            name: t(`areas.${r.p}`),
            href: `${base}/profit-and-loss?${query}&part=${r.p}`,
            cells: [
              { value: r.sales ? cellPounds(t, r.sales) : pounds(0) },
              ...(plan ? [against(r.salesOff, false)] : []),
              { value: share(r.wages) },
              ...(plan ? [against(r.off, r.hidden)] : []),
            ],
          })),
          {
            key: "total",
            name: t("dash.departments.total"),
            strong: true,
            cells: [
              { value: cellPounds(t, sales) },
              ...(plan ? [against(total(rows.map((r) => r.salesOff)), false)] : []),
              { value: share(wages) },
              ...(plan
                ? [
                    against(
                      total(rows.map((r) => r.off)),
                      rows.some((r) => r.hidden),
                    ),
                  ]
                : []),
            ],
          },
        ]}
      />
      <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm">
        {t("dash.departments.note")}
      </p>
    </TintBox>
  );
}
