import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/feedback";
import { formatDate } from "@/core/time";
import type { HolidayBalance } from "../entitlement";

/**
 * A person's holiday balance in hours, with days where their normal day is known. Agency
 * workers and rolled-up holiday pay show why there is no balance. Always says the figure is
 * calculated by Taventra and must be checked with the payroll provider.
 */
export function HolidayBalanceView({
  balance,
  idPrefix = "hb",
  sideBySide = false,
}: {
  balance: HolidayBalance | null;
  idPrefix?: string;
  /** The three figures next to each other: My shifts on a phone. */
  sideBySide?: boolean;
}) {
  const t = useTranslations("holiday");
  if (!balance) return <p className="text-muted-foreground text-sm">{t("unavailable")}</p>;
  if (!balance.hasBalance)
    return (
      <Alert tone="info" title={t(`none.${balance.reason}.title`)} live={false}>
        <p className="text-sm">{t(`none.${balance.reason}.body`)}</p>
      </Alert>
    );
  const figures = [
    ["left", balance.leftHours, balance.leftDays],
    ["booked", balance.bookedHours, balance.bookedDays],
    ["pending", balance.pendingHours, balance.pendingDays],
  ] as const;
  return (
    <div className="flex flex-col gap-2">
      {sideBySide ? (
        <dl className="grid grid-cols-3 gap-2 text-center sm:gap-3">
          {figures.map(([k, hours, days]) => (
            <div key={k} className="bg-surface-muted min-w-0 rounded-md p-2 sm:p-3">
              <dt className="text-muted-foreground text-xs">{t(`tiles.${k}`)}</dt>
              <dd className="text-xl font-bold tabular-nums sm:text-2xl">
                {t("hours", { n: hours })}
              </dd>
              {days !== null ? (
                <dd className="text-muted-foreground text-xs tabular-nums">
                  {t("days", { n: days })}
                </dd>
              ) : null}
            </div>
          ))}
        </dl>
      ) : (
        <dl>
          {figures.map(([k, hours, days]) => (
            <div
              key={k}
              className="border-border flex min-h-11 flex-wrap items-center justify-between gap-x-4 border-b py-1.5"
            >
              <dt>{t(`tiles.${k}`)}</dt>
              <dd className="font-bold tabular-nums">
                {t("hours", { n: hours })}
                {days !== null ? (
                  <span className="text-muted-foreground font-normal">
                    {" "}
                    ({t("days", { n: days })})
                  </span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p id={`${idPrefix}-hint`} className="text-muted-foreground text-sm">
        {[
          balance.entitlementDays !== null
            ? t("entitlementDays", {
                hours: balance.entitlementHours,
                days: balance.entitlementDays,
                from: formatDate(balance.from),
                to: formatDate(balance.to),
              })
            : t("entitlement", {
                hours: balance.entitlementHours,
                from: formatDate(balance.from),
                to: formatDate(balance.to),
              }),
          balance.manual
            ? t("manual")
            : balance.basis === "irregular"
              ? t("irregular", { worked: balance.workedHours ?? 0 })
              : t("fixed"),
          t("accuracy"),
        ].join(" ")}
      </p>
    </div>
  );
}

/** The balance as one line, for a computer: the whole breakdown is on Requests. */
export function HolidayBalanceLine({ balance }: { balance: HolidayBalance | null }) {
  const t = useTranslations("holiday");
  if (!balance?.hasBalance) return <HolidayBalanceView balance={balance} idPrefix="hb-line" />;
  return (
    <p>
      <span className="font-bold tabular-nums">
        {t("tiles.left")}: {t("hours", { n: balance.leftHours })}
        {balance.leftDays !== null ? ` (${t("days", { n: balance.leftDays })})` : ""}
      </span>{" "}
      <span className="text-muted-foreground text-sm">{t("accuracy")}</span>
    </p>
  );
}
