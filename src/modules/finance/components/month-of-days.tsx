import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { ListRow } from "@/components/ui/list-row";
import { ActionRow, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate } from "@/core/time";
import type { DayRow, MonthOfDays, summaryOf } from "../day-close";
import { differenceWords, exact, shortDay } from "../day-words";
import { formatMonth } from "../months";
import type { Say } from "../pl-words";
import { BankingForm, UndoBankingForm } from "./day-forms";

type Summary = ReturnType<typeof summaryOf>;
const DAYS_NAMED = 5;

/** Beside a day: how its month stands. */
export async function MonthBox({
  summary,
  month,
  href,
}: {
  summary: Summary;
  month: string;
  href: string;
}) {
  const t = await getTranslations("finance.close.day.monthBox");
  const td = (await getTranslations("finance.close.day")) as unknown as Say;
  const { changed } = summary;
  return (
    <TintBox heading="h2" tone="cream" title={formatMonth(month)}>
      <OpenRows>
        <ActionRow
          title={t("closed")}
          meta={
            changed.length
              ? t("changed", {
                  n: changed.length,
                  days: changed
                    .slice(0, DAYS_NAMED)
                    .map((d) => formatDate(d).slice(0, 5))
                    .join(", "),
                })
              : undefined
          }
          word={t("of", { closed: summary.closed, of: summary.of })}
        />
        <ActionRow
          title={t("cash")}
          word={
            summary.cashDifference === null
              ? t("none")
              : differenceWords(td, summary.cashDifference)
          }
          alert={Boolean(summary.cashDifference)}
        />
        <Link
          href={href}
          className="text-accent-text hover:bg-surface-muted flex min-h-12 items-center px-5 font-semibold focus-visible:outline-offset-[-3px]"
        >
          {t("open")}
        </Link>
      </OpenRows>
    </TintBox>
  );
}

/** The month as a list: each day with what it is waiting for. */
export async function MonthOfDaysList({
  data,
  summary,
  base,
}: {
  data: MonthOfDays;
  summary: Summary;
  /** The address of the property's days. */
  base: string;
}) {
  const t = await getTranslations("finance.close.month");
  const td = (await getTranslations("finance.close.day")) as unknown as Say;
  const status = (d: DayRow): React.ComponentProps<typeof ListRow>["status"] => {
    if (d.changed) return { label: t("status.changed"), tone: "danger" };
    if (d.status === "not_started" && d.day === data.today)
      return { label: t("status.today"), tone: "neutral" };
    const tone = (
      { closed: "success", handed_in: "accent", draft: "warning", reopened: "warning" } as const
    )[d.status as "closed"];
    return { label: t(`status.${d.status}`), tone: tone ?? "neutral" };
  };
  const about = (d: DayRow) => {
    const money = [
      d.net_pence !== null && t("row.sales", { amount: exact(d.net_pence) }),
      d.status === "closed" &&
        d.cash_difference !== null &&
        t("row.cash", { difference: differenceWords(td, d.cash_difference) }),
    ];
    const who =
      d.status === "closed"
        ? t(d.one_person ? "row.onePerson" : "row.signed", { name: d.signed_by ?? td("somebody") })
        : d.status === "handed_in"
          ? t("row.handed", { name: d.submitted_by ?? td("somebody") })
          : null;
    return [money.filter(Boolean).join(", "), who].filter(Boolean).join(". ") || undefined;
  };
  return (
    <TintBox
      heading="h2"
      tone="peach"
      title={t("days")}
      count={t("daysCount", { closed: summary.closed, of: summary.of })}
    >
      <OpenRows>
        {[...data.days].reverse().map((d) => (
          <ListRow
            key={d.day}
            href={`${base}/${d.day}`}
            title={shortDay(d.day)}
            meta={about(d)}
            status={status(d)}
            fullTitle
            phoneFit
          />
        ))}
      </OpenRows>
    </TintBox>
  );
}

/** What went to the bank, and what is still in the safe. */
export async function BankBox({
  data,
  enter,
  ...at
}: {
  data: MonthOfDays;
  enter: boolean;
  orgSlug: string;
  location: string;
}) {
  const t = await getTranslations("finance.close.month.bank");
  const td = await getTranslations("finance.close.day");
  const left = data.not_banked_pence;
  return (
    <TintBox heading="h2" tone="cream" title={t("title")}>
      <OpenRows>
        <p className="px-5 py-4 font-semibold">
          {left > 0
            ? t("left", { amount: exact(left) })
            : t(left < 0 ? "over" : "none", { amount: exact(-left) })}
        </p>
        {enter ? (
          <OpenRow title={t("add")} openLabel={undefined} key={data.bankings.length}>
            <BankingForm {...at} today={data.today} left={left} />
          </OpenRow>
        ) : null}
        {data.bankings.map((b) => {
          const about = t("line", { day: formatDate(b.banked_on), amount: exact(b.pence) });
          return (
            <ActionRow
              key={b.id}
              title={about}
              meta={[b.reference, t("by", { name: b.recorded_by ?? td("somebody") })]
                .filter(Boolean)
                .join(". ")}
            >
              {enter ? <UndoBankingForm {...at} id={b.id} about={about} /> : null}
            </ActionRow>
          );
        })}
        {data.bankings.length ? null : (
          <p className="text-muted-foreground px-5 py-4">{t("empty")}</p>
        )}
      </OpenRows>
    </TintBox>
  );
}
