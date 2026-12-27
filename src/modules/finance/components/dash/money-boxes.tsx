import Link from "@/components/ui/link";
import { FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { yearName } from "../../budget";
import { mayOpenCash } from "../../cash-access";
import { canSpend, lowestWeek, missingForAnswer, type CashWeek } from "../../cash-flow";
import { loadCashFlow } from "../../cash-load";
import type { CashFlow } from "../../cash-setup";
import { weeksOf } from "../../cash-words";
import { pounds } from "../../dash-words";
import type { Say } from "../../pl-words";
import { loadPurchases, loadPurchaseYear, type PurchaseYear } from "../../purchase-load";
import { isGoing, yearOfPurchases } from "../../purchases";
import type { FinanceSetup } from "../../setup";
import type { Headline } from "./headline";

/** What an owner sees beside the profit: the bank, and what is being bought. Both only for the whole business. */

export type Money = {
  /** null: this person may not see it, or somebody else is working the months out. */
  cash: { flow: CashFlow; weeks: CashWeek[]; spare: number | null } | null;
  buying: { year: PurchaseYear; sum: ReturnType<typeof yearOfPurchases>; going: number } | null;
};

export const loadMoney = cache(async (ws: Workspace, setup: FinanceSetup): Promise<Money> => {
  if (!setup.whole_business) return { cash: null, buying: null };
  const [flow, buying] = await Promise.all([
    mayOpenCash(ws, setup) ? loadCashFlow(ws, null) : null,
    loadPurchaseYear(ws, null, null).then(async (year) => {
      const rows = await loadPurchases(ws, null, year.year);
      return {
        year,
        sum: yearOfPurchases(rows, year.total),
        going: rows.filter(isGoing).length,
      };
    }),
  ]);
  const weeks = flow?.balance ? weeksOf(flow) : [];
  return {
    cash: flow && {
      flow,
      weeks,
      spare:
        weeks.length && !missingForAnswer(flow.gaps).length
          ? canSpend(weeks, flow.settings.lowest_pence)
          : null,
    },
    buying,
  };
});

const down = (pence: number) => pounds(Math.floor(pence / 100) * 100);

/** The third and the fourth figure of the business: only what is known takes the place of a usual one. */
export function moneyFigures(t: Say, { cash, buying }: Money, base: string): Headline[] {
  return [
    ...(cash && cash.spare !== null
      ? [
          {
            key: "cash",
            label: t("cash.figures.spend"),
            value: down(Math.max(0, cash.spare)),
            href: `${base}/cash-flow`,
            ...(cash.spare < 0
              ? { against: { words: t("cash.figures.belowMinimum"), tone: "bad" as const } }
              : {
                  note: t("dash.money.above", {
                    amount: pounds(cash.flow.settings.lowest_pence!),
                  }),
                }),
          },
        ]
      : []),
    ...(buying?.sum.waitingCount
      ? [
          {
            key: "waiting",
            label: t("capex.figures.waiting"),
            value: pounds(buying.sum.waiting),
            note: t("capex.figures.waitingNote", { count: buying.sum.waitingCount }),
            href: `${base}/capex?property=all`,
          },
        ]
      : []),
  ];
}

const LINK = "inline-flex min-h-11 items-center font-semibold underline underline-offset-4";

export function MoneyBoxes({ t, money, base }: { t: Say; money: Money; base: string }) {
  const { cash, buying } = money;
  return (
    <>
      {cash ? <CashBox t={t} cash={cash} base={base} /> : null}
      {buying && (buying.year.total !== null || buying.going || buying.sum.waitingCount) ? (
        <BuyingBox t={t} buying={buying} base={base} />
      ) : null}
    </>
  );
}

function CashBox({ t, cash, base }: { t: Say; cash: NonNullable<Money["cash"]>; base: string }) {
  const { flow, weeks, spare } = cash;
  const low = weeks.length ? lowestWeek(weeks) : null;
  const missing = missingForAnswer(flow.gaps);
  return (
    <TintBox
      heading="h2"
      tone="mauve"
      className="order-3 lg:order-none"
      title={t("dash.money.cash")}
      action={
        <Link className={LINK} href={`${base}/cash-flow`}>
          {t("dash.money.openCash")}
        </Link>
      }
    >
      <FactRows
        phoneFit
        facts={[
          {
            label: (
              <Two
                a={t("dash.money.bank")}
                b={
                  flow.balance
                    ? t("cash.figures.bankNote", { day: formatDate(flow.balance.on_day) })
                    : t("dash.money.bankNone")
                }
              />
            ),
            value: flow.balance ? pounds(flow.balance.pence) : t("dash.money.notEntered"),
          },
          low && {
            label: (
              <Two
                a={t("cash.figures.lowest")}
                b={t("cash.figures.lowestNote", { day: formatDate(low.lowDay.day) })}
              />
            ),
            value: pounds(low.lowDay.pence),
          },
          low && {
            label: (
              <Two
                a={t("cash.figures.spend")}
                b={
                  missing.length
                    ? t("cash.figures.unknownNote", {
                        names: missing.map((k) => t(`cash.needs.${k}`)).join(", "),
                      })
                    : spare === null
                      ? t("cash.figures.noMinimum")
                      : spare < 0
                        ? t("cash.figures.belowMinimum")
                        : t("dash.money.after")
                }
              />
            ),
            value: spare === null ? t("cash.figures.unknown") : down(Math.max(0, spare)),
          },
        ]}
      />
    </TintBox>
  );
}

function BuyingBox({
  t,
  buying: { year, sum, going },
  base,
}: {
  t: Say;
  buying: NonNullable<Money["buying"]>;
  base: string;
}) {
  return (
    <TintBox
      heading="h2"
      tone="cream"
      className="order-3 lg:order-none"
      title={t("dash.money.buying", { year: yearName(year.year) })}
      action={
        <Link className={LINK} href={`${base}/capex?property=all`}>
          {t("dash.money.openCapex")}
        </Link>
      }
    >
      <FactRows
        phoneFit
        facts={[
          {
            label: t("capex.list.budget"),
            value: year.total === null ? t("capex.figures.budgetNone") : pounds(year.total),
          },
          {
            label: (
              <Two a={t("capex.figures.expected")} b={t("dash.money.going", { count: going })} />
            ),
            value: pounds(sum.agreed),
          },
          sum.waitingCount > 0 && {
            label: (
              <Two
                a={t("capex.figures.waiting")}
                b={t("capex.figures.waitingNote", { count: sum.waitingCount })}
              />
            ),
            value: pounds(sum.waiting),
          },
        ]}
      />
    </TintBox>
  );
}

const Two = ({ a, b }: { a: string; b: string }) => (
  <>
    <span className="font-semibold">{a}</span>
    <span className="text-muted-foreground block text-sm">{b}</span>
  </>
);
