import { getTranslations } from "next-intl/server";
import { LinkTabs } from "@/components/ui/link-tabs";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { formatDate } from "@/core/time";
import { cn } from "@/lib/utils";
import { PERIODS, type Period } from "@/modules/reporting/report";

const DAY_PRESETS: Period[] = [...PERIODS, "all"];

/**
 * The report period: the presets as links and a custom range as a small GET form.
 * Shared by the Reports hub and the operations summary. `hidden` carries other
 * query values (the summary's property scope) through the custom form.
 */
export async function ReportPeriod({
  action,
  href,
  period,
  from,
  to,
  since,
  today,
  hidden = {},
  idPrefix = "report",
  presets = DAY_PRESETS,
}: {
  action: string;
  href: (p: Period) => string;
  period: Period;
  from: string;
  to: string;
  since: string;
  today: string;
  hidden?: Record<string, string>;
  idPrefix?: string;
  /** Which preset links to show (default: last 7/30/90 days and since the start). */
  presets?: Period[];
}) {
  const t = await getTranslations("reports");
  return (
    <>
      <LinkTabs
        label={t("filters")}
        tabs={presets.map((p) => ({
          href: href(p),
          label:
            p === "all"
              ? t("sinceStart")
              : typeof p === "number"
                ? t("lastDays", { n: p })
                : t(`calendar.${p as "week" | "lastWeek" | "month" | "lastMonth"}`),
          active: p === period,
        }))}
      />
      <details className="group relative">
        <summary
          aria-current={period === "custom" ? "page" : undefined}
          className={cn(
            "border-border flex min-h-11 cursor-pointer list-none items-center rounded-full border px-4 text-[13px] font-bold whitespace-nowrap sm:min-h-9 [&::-webkit-details-marker]:hidden",
            period === "custom"
              ? "bg-accent text-accent-foreground shadow-[inset_0_0_0_1px_var(--foreground)]"
              : "bg-surface-muted text-muted-foreground hover:text-foreground",
          )}
        >
          {period === "custom" ? `${formatDate(from)} – ${formatDate(to)}` : t("customDates")}
        </summary>
        <form
          method="get"
          action={action}
          className="border-border bg-surface absolute top-full left-0 z-20 mt-2 flex w-max max-w-[calc(100vw-2rem)] flex-wrap items-end gap-3 rounded-lg border p-3 shadow-lg"
        >
          <input type="hidden" name="period" value="custom" />
          {Object.entries(hidden).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${idPrefix}-from`}>{t("from")}</Label>
            <Input
              id={`${idPrefix}-from`}
              name="from"
              type="date"
              required
              min={since}
              max={today}
              defaultValue={from}
              className="sm:h-10"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${idPrefix}-to`}>{t("to")}</Label>
            <Input
              id={`${idPrefix}-to`}
              name="to"
              type="date"
              required
              min={since}
              max={today}
              defaultValue={to}
              className="sm:h-10"
            />
          </div>
          <Button type="submit" size="sm" className="h-11 sm:h-9">
            {t("show")}
          </Button>
        </form>
      </details>
    </>
  );
}
