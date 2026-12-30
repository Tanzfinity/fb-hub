import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can } from "@/core/tenancy";
import { loadBudgets } from "../../budget-load";
import { againstWords, cellPounds, changesOf, pounds } from "../../dash-words";
import { foodMargin } from "../../key-figures";
import { siteProfit, type Picture } from "../../month-picture";
import { againstOf, groupOf } from "../../overview";
import { loadPicture, type MonthPicture } from "../../picture-load";
import { formatShare, type Say } from "../../pl-words";
import { locationsIn, type FinanceSetup } from "../../setup";
import { FigureTable, type FigureCell, type FigureRow } from "../figure-table";
import { HiddenWhy } from "../hidden-why";
import type { ViewProps } from "./month-view";
import { loadMoney, MoneyBoxes } from "./money-boxes";
import { NeedsYou } from "./needs";
import { Trend } from "./trend";

/** The first screen of whoever has several properties: each of them, the one furthest below its budget first. */
export async function BusinessView({ ws, setup, month, now, base }: ViewProps) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const [loaded, budgets] = await Promise.all([
    loadPicture(ws, setup, null, month, now),
    can(ws, "finance.approve_budget") ? loadBudgets(ws) : [],
  ]);
  if (!loaded) return null;
  const { picture, places, central } = loaded;
  // The bank and the purchases are as they are today, so not beside an earlier month.
  const today = month === now;
  return (
    <div className="flex flex-col gap-5">
      {loaded.current ? null : <Alert tone="warning">{t("pl.stale")}</Alert>}
      <HiddenWhy
        t={t}
        views={[picture, central, ...places.map((p) => p.picture)].flatMap((p) => [
          p?.now,
          p?.plan,
        ])}
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)] lg:items-start">
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          <Properties {...{ t, setup, loaded, month, base }} />
          {setup.whole_business ? (
            <Suspense
              key={month}
              fallback={<Skeleton className="order-4 h-80 rounded-(--radius-box) lg:order-none" />}
            >
              <div className="order-4 min-w-0 lg:order-none">
                <Trend {...{ ws, setup, month, loaded }} place={null} />
              </div>
            </Suspense>
          ) : null}
        </div>
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          <div className="order-1 min-w-0 lg:order-none">
            <Suspense key={month} fallback={<Skeleton className="h-60 rounded-(--radius-box)" />}>
              <Needs
                {...{ t, ws, setup, loaded, month, base, budgets }}
                place={null}
                open={month >= now}
                today={today}
              />
            </Suspense>
          </div>
          {today ? (
            <Suspense
              fallback={<Skeleton className="order-3 h-44 rounded-(--radius-box) lg:order-none" />}
            >
              <Boxes {...{ t, ws, setup, base }} />
            </Suspense>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The cash flow takes longest to work out, so the profit of the properties and the chart don't wait for it. */
async function Needs({
  today,
  ...props
}: Omit<React.ComponentProps<typeof NeedsYou>, "cash"> & { today: boolean }) {
  const money = today ? await loadMoney(props.ws, props.setup) : null;
  return <NeedsYou {...props} cash={money?.cash ?? null} />;
}
async function Boxes({
  ws,
  setup,
  ...props
}: Omit<React.ComponentProps<typeof MoneyBoxes>, "money"> & Pick<ViewProps, "ws" | "setup">) {
  return <MoneyBoxes {...props} money={await loadMoney(ws, setup)} />;
}

function Properties({
  t,
  setup,
  loaded,
  month,
  base,
}: {
  t: Say;
  setup: FinanceSetup;
  loaded: MonthPicture;
  month: string;
  base: string;
}) {
  const title = t("dash.business.title");
  if (!loaded.places.length)
    return (
      <TintBox className="order-2 lg:order-none" heading="h2" tone="mauve" title={title}>
        <BoxBody>
          <p>{t("overview.propertiesAccounts")}</p>
        </BoxBody>
      </TintBox>
    );
  const names = new Map(locationsIn(setup, month).map((l) => [l.id, l.name]));
  const leavesOut = setup.settings.site_profit_leaves_out;
  // Without the pay no profit can be shown, so the properties stand beside each other by their sales.
  const shut = groupOf(loaded.picture.now, "ebitda").word === "hidden";
  const of = shut ? "sales" : "ebitda";
  const offOf = ({ now, plan }: Picture) =>
    plan ? againstOf(of, groupOf(now, of), groupOf(plan, of)).pence : null;
  const against = (p: Picture): FigureCell => {
    const pence = offOf(p);
    if (pence !== null)
      return {
        value: againstWords(t, of, pence),
        tone: Math.abs(pence) < 50 ? "quiet" : pence > 0 ? "good" : "bad",
      };
    const hidden = [p.now, p.plan].some((v) => v && groupOf(v, of).word === "hidden");
    return {
      value: t(
        !p.plan
          ? "dash.business.noBudget"
          : hidden
            ? "pl.words.hidden"
            : "overview.against.unentered",
      ),
      tone: "quiet",
    };
  };
  const sites = loaded.places.map((p) => siteProfit(p.picture.now, leavesOut));
  const site = (n: number | null, p: Picture) =>
    n === null
      ? t(groupOf(p.now, "ebitda").word === "hidden" ? "pl.words.hidden" : "pl.words.incomplete")
      : pounds(n);
  /** The one fact that says most: the largest difference that is worse than the budget, and what is still to come. */
  const note = (id: string, { now, plan }: Picture) => {
    const worst = plan
      ? changesOf(now, plan)
          .filter((c) => c.pence !== null && c.pence <= -50)
          .sort((a, b) => a.pence! - b.pence!)[0]
      : undefined;
    const days = loaded.soFar?.places.find((p) => p.locationId === id)?.missing.length ?? 0;
    return (
      [
        worst &&
          t(`dash.is.${worst.key}`, { words: againstWords(t, worst.key, worst.against.pence!) }),
        days > 0 && `${t("dash.business.days", { count: days })}.`,
      ]
        .filter(Boolean)
        .join(" ") || undefined
    );
  };
  const order = loaded.places
    .map((p, i) => ({ ...p, site: sites[i], off: offOf(p.picture) }))
    .sort((a, b) => (a.off ?? Infinity) - (b.off ?? Infinity) || 0);
  const all = sites.every((n) => n !== null) ? sites.reduce<number>((n, x) => n + x!, 0) : null;
  const margin = ({ soFar }: Picture): FigureCell => {
    const { now, stock } = foodMargin(soFar, null);
    if (now.value === null) return { value: t("overview.against.unknown"), tone: "quiet" };
    const share = formatShare(now.value);
    return { value: stock ? t(`gross.short.${stock}`, { share }) : share };
  };
  const cells = (p: Picture, own: FigureCell): FigureCell[] =>
    shut
      ? [{ value: cellPounds(t, groupOf(p.soFar, "sales")) }, margin(p), against(p)]
      : [own, { value: cellPounds(t, groupOf(p.now, "ebitda")) }, against(p)];
  const rows: FigureRow[] = [
    ...order.map((p) => ({
      key: p.id,
      name: names.get(p.id) ?? "",
      href: `${base}?view=month&month=${month.slice(0, 7)}&property=${p.id}`,
      note: note(p.id, p.picture),
      cells: cells(p.picture, { value: site(p.site, p.picture) }),
    })),
    ...(loaded.central && !shut
      ? [
          {
            key: "central",
            name: t("dash.business.central"),
            note: t("dash.business.centralNote"),
            href: `${base}/costs?month=${month.slice(0, 7)}`,
            cells: cells(loaded.central, { value: t("dash.business.notIncluded"), tone: "quiet" }),
          },
        ]
      : []),
    {
      key: "whole",
      name: t(setup.whole_business ? "dash.business.whole" : "dash.business.yours"),
      strong: true,
      cells: cells(loaded.picture, { value: site(all, loaded.picture) }),
    },
  ];
  return (
    <TintBox
      className="order-2 lg:order-none"
      heading="h2"
      tone="mauve"
      title={title}
      count={t("dash.business.order")}
    >
      <FigureTable
        more={!shut}
        label={title}
        columns={[
          t("dash.business.property"),
          ...(shut
            ? [
                t(`dash.figure.sales.${loaded.picture.kind === "actual" ? "actual" : "so_far"}`),
                t("overview.tiles.food"),
              ]
            : [
                t("dash.business.site"),
                t(
                  loaded.picture.kind === "expected"
                    ? "dash.business.expected"
                    : `dash.figure.ebitda.${loaded.picture.kind}`,
                ),
              ]),
          t("dash.business.against"),
        ]}
        rows={rows}
      />
      {shut ? null : (
        <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm">
          {t(
            `dash.business.leavesOut.${["none", ...[...leavesOut].sort()].slice(leavesOut.length ? 1 : 0).join("_")}`,
          )}
        </p>
      )}
    </TintBox>
  );
}
