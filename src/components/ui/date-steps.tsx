import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "@/components/ui/link";
import { DatePick } from "@/components/ui/date-pick";
import { addDays, formatDate } from "@/core/time";
import { cn } from "@/lib/utils";

/** White with a line round it, as the rota's head buttons; 44 px to tap on a phone. */
const box =
  "bg-surface border-border text-foreground inline-flex h-11 shrink-0 items-center justify-center rounded-[10px] border shadow-xs focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none sm:h-10";
const press = "hover:bg-surface-muted cursor-pointer";
/** Paper has the date, without its buttons. */
const paper = "print:hidden";

export type DateStep = {
  href: string;
  /** What it moves to, for screen readers and as a tip: "Previous week". */
  label: string;
  /** For a part that loads the dates itself; the address still works without script. */
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
};

/**
 * The one way to move between days, weeks, months or years (owner, 01/01/2027): the arrow back,
 * the date or period, the arrow on, and "Today", "This week" or "This month" only when somewhere
 * else. An arrow is null at the end of what can be opened: it stays, greyed, so nothing jumps.
 * With `pick` the date is a button that opens a date field. `WeekSteps`, `DaySteps`, `MonthSteps`
 * and Finance's `MonthBar` fill it in; paging through a list ("Load earlier") is not a date.
 */
export function DateSteps({
  previous,
  next,
  now,
  pick,
  children,
  as: As = "p",
  id,
  label,
  className,
}: {
  previous: DateStep | null;
  next: DateStep | null;
  /** Back to today, with the word it shows. Null or left out when today is on show. */
  now?: DateStep | null;
  /** Lets people choose a date: the address on show, and the parameter that holds the date. */
  pick?: { href: string; name: string; value: string; min?: string; max?: string; week?: boolean };
  /** The date or period on show. */
  children: React.ReactNode;
  /** A heading where the period is the title of what is under it. */
  as?: "p" | "h2" | "h3";
  /** The id of the date itself, to name a part after it. */
  id?: string;
  /** Names the group for screen readers. */
  label?: string;
  className?: string;
}) {
  const t = useTranslations("common.dates");
  const period = (
    <As id={id} className="min-w-0 text-center leading-tight tabular-nums">
      {children}
    </As>
  );
  const arrow = (step: DateStep | null, Icon: typeof ChevronLeft, none: string) =>
    step ? (
      <Link
        href={step.href}
        aria-label={step.label}
        title={step.label}
        onClick={step.onClick}
        className={cn(box, press, paper, "w-11 sm:w-10")}
      >
        <Icon className="size-5" aria-hidden />
      </Link>
    ) : (
      <span
        role="link"
        aria-disabled="true"
        aria-label={none}
        className={cn(box, paper, "w-11 opacity-50 sm:w-10")}
      >
        <Icon className="size-5" aria-hidden />
      </span>
    );
  return (
    <div
      role="group"
      aria-label={label ?? t("label")}
      data-date-steps
      className={cn(
        "flex flex-wrap items-center gap-2 text-base font-semibold max-sm:w-full",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2 max-sm:w-full">
        {arrow(previous, ChevronLeft, t("noEarlier"))}
        {pick ? (
          <DatePick
            href={pick.href}
            name={pick.name}
            value={pick.value}
            min={pick.min}
            max={pick.max}
            words={{
              choose: t("choose"),
              field: t(pick.week ? "goToWeek" : "goTo"),
              show: t("show"),
            }}
            className={cn(
              box,
              press,
              "w-full gap-2 px-3 print:border-0 print:p-0 print:shadow-none",
            )}
          >
            {period}
          </DatePick>
        ) : (
          // As wide as the longest month, so the arrow on stays under the pointer.
          <div className="min-w-0 max-sm:flex-1 sm:min-w-38">{period}</div>
        )}
        {arrow(next, ChevronRight, t("noLater"))}
      </div>
      {now ? (
        <Link
          href={now.href}
          onClick={now.onClick}
          className={cn(box, press, paper, "px-4 text-sm font-medium max-sm:w-full")}
        >
          {now.label}
        </Link>
      ) : null}
    </div>
  );
}

type Shared = Pick<React.ComponentProps<typeof DateSteps>, "as" | "id" | "label" | "className">;

/** One week, Monday to Sunday. Any day in the parameter must open its week. */
export function WeekSteps({
  monday,
  thisMonday,
  href,
  name = "week",
  first,
  last,
  children,
  ...rest
}: Shared & {
  monday: string;
  /** The Monday of today's week. */
  thisMonday: string;
  href: (monday: string) => string;
  /** The parameter that holds the week; null where the page has its own date field. */
  name?: string | null;
  /** The Mondays of the first and the last week that can be opened. */
  first?: string;
  last?: string;
  /** Other words for the week than its first and last day. */
  children?: React.ReactNode;
}) {
  const t = useTranslations("common.dates");
  return (
    <DateSteps
      {...rest}
      previous={
        first && monday <= first
          ? null
          : { href: href(addDays(monday, -7)), label: t("previousWeek") }
      }
      next={
        last && monday >= last ? null : { href: href(addDays(monday, 7)), label: t("nextWeek") }
      }
      now={monday === thisMonday ? null : { href: href(thisMonday), label: t("thisWeek") }}
      pick={
        name
          ? {
              href: href(monday),
              name,
              value: monday,
              min: first,
              max: last && addDays(last, 6),
              week: true,
            }
          : undefined
      }
    >
      {children ?? t("range", { from: formatDate(monday), to: formatDate(addDays(monday, 6)) })}
    </DateSteps>
  );
}

/** One day. */
export function DaySteps({
  day,
  today,
  href,
  name,
  last,
  children,
  ...rest
}: Shared & {
  day: string;
  today: string;
  href: (day: string) => string;
  /** The parameter that holds the day; null where the address or the page has its own. */
  name: string | null;
  /** The last day that can be opened. */
  last?: string;
  /** Other words for the day than DD/MM/YYYY. */
  children?: React.ReactNode;
}) {
  const t = useTranslations("common.dates");
  return (
    <DateSteps
      {...rest}
      previous={{ href: href(addDays(day, -1)), label: t("previousDay") }}
      next={last && day >= last ? null : { href: href(addDays(day, 1)), label: t("nextDay") }}
      now={day === today ? null : { href: href(today), label: t("today") }}
      pick={name ? { href: href(day), name, value: day, max: last } : undefined}
    >
      {children ?? formatDate(day)}
    </DateSteps>
  );
}
