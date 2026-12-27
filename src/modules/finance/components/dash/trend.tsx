import { getTranslations } from "next-intl/server";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { Workspace } from "@/core/tenancy";
import { pounds, shortPounds } from "../../dash-words";
import { trendOf } from "../../month-picture";
import { addMonths, formatMonth, monthsBetween } from "../../months";
import { groupOf } from "../../overview";
import { isPartial } from "../../profit-loss";
import type { MonthPicture } from "../../picture-load";
import { loadYearBefore } from "../../picture-load";
import type { Say } from "../../pl-words";
import type { FinanceSetup } from "../../setup";
import { TrendChart } from "./trend-chart";

/** EBITDA of the month and the 12 before it, each beside its budget; sales for somebody who may not see the profit. */
export async function Trend({
  ws,
  setup,
  place,
  month,
  loaded,
}: {
  ws: Workspace;
  setup: FinanceSetup;
  place: string | null;
  month: string;
  loaded: MonthPicture;
}) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const { now, plan, kind } = loaded.picture;
  const of = groupOf(now, "ebitda").word === "hidden" ? "sales" : "ebitda";
  const title = t(`dash.trend.title.${of}`);
  const before = await loadYearBefore(ws, setup, place, month);
  const months = monthsBetween(addMonths(month, -12), month);
  const words = { from: formatMonth(months[0]), to: formatMonth(month) };
  const box = (children: React.ReactNode) => (
    <TintBox heading="h2" tone="cream" title={title} count={t("dash.trend.period", words)}>
      {children}
    </TintBox>
  );
  if (!before)
    return box(
      <BoxBody>
        <p>{t("dash.trend.failed")}</p>
      </BoxBody>,
    );
  const cell = groupOf(now, of);
  const trend = trendOf({
    months,
    ...before,
    place,
    seesPay: setup.sees_pay,
    of,
    last: {
      now: isPartial(cell) ? null : cell.pence,
      plan: plan && groupOf(plan, of).pence,
      why:
        cell.word === "hidden"
          ? "hidden"
          : cell.pence === null || isPartial(cell)
            ? "missing"
            : null,
    },
  });
  const letter = (m: string) => formatMonth(m).slice(0, 1);
  return box(
    <TrendChart
      format={shortPounds}
      labels={{
        toggle: t("dash.trend.toggle"),
        caption: title,
        month: t("dash.trend.month"),
        actual: t("dash.trend.actual"),
        expected: t("dash.trend.expected"),
        budget: t("dash.trend.budget"),
        gap: t("dash.trend.gap"),
      }}
      bars={trend.map((m) => {
        const nowWords = m.now === null ? t(`dash.trend.${m.why ?? "missing"}`) : pounds(m.now);
        const planWords = m.plan === null ? t("dash.trend.noBudget") : pounds(m.plan);
        return {
          key: m.month,
          short: letter(m.month),
          name: formatMonth(m.month),
          now: m.now,
          plan: m.plan,
          nowWords,
          planWords,
          words: t("dash.trend.known", {
            month: formatMonth(m.month),
            amount: nowWords,
            budget:
              m.plan === null
                ? t("dash.trend.budgetNone")
                : t("dash.trend.budgetIs", { amount: planWords }),
          }),
          expected: m.month === month && kind !== "actual",
        };
      })}
    />,
  );
}
