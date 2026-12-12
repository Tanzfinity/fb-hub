import { getTranslations } from "next-intl/server";
import { ArrowRight, Check, ClipboardCheck, UsersRound, UtensilsCrossed } from "lucide-react";
import Link from "@/components/ui/link";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import type { DashCtx } from "./registry";
import { loadChecksToday, loadEventsToday, loadShiftsToday } from "./data";
import { gates } from "./gates";
import { todaysPlan, type PlanItem } from "./plan";
import { CALENDAR_ANCHOR } from "./format";

/** At most this many rows; the rest are counted. */
const MAX_ROWS = 6;
/** Rows on phones, where the Overview stays short (approved 12/12/2026). */
const PHONE_ROWS = 3;

const ICON = { check: ClipboardCheck, event: UtensilsCrossed, shifts: UsersRound } as const;

/**
 * Today's Plan (approved boards, 08/12/2026): today's timed items that the Overview already
 * loads (checks due, events with their covers, shift starts), in time order. "View calendar"
 * goes to the Overview's own calendar card, shown only when that card is on the page.
 * Briefings are not loaded on the Overview, so they are not listed (recorded deviation).
 */
export async function TodaysPlanCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const t = await getTranslations("app.dashboard.plan");
  const base = `/app/${ws.organisation.slug}`;
  const [checks, events, shifts] = await Promise.all([
    loadChecksToday(ws, scope),
    loadEventsToday(ws, scope, today),
    loadShiftsToday(ws, scope, today),
  ]);
  const { items, failed } = todaysPlan({
    checks,
    events,
    shifts,
    today,
    base,
    showWhere: scope.locationIds.length > 1,
  });
  const shown = items.slice(0, MAX_ROWS);
  const calendar = gates.events(ws) || gates.leave(ws);

  const title = (i: PlanItem) => {
    if (i.kind === "shifts") return t("shiftsStart", { count: i.count });
    if (i.kind === "event")
      return (
        <>
          {i.title} <span className="font-normal">{t("eventGuests", { count: i.guests })}</span>
        </>
      );
    return (
      <>
        {i.title}
        {i.where ? <span className="text-muted-foreground font-normal"> ({i.where})</span> : null}
      </>
    );
  };

  return (
    <Card className="flex h-full min-w-0 flex-col px-5 pt-5 pb-3 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="text-lg leading-6 font-semibold tracking-tight sm:text-xl">{t("title")}</h2>
        {calendar ? (
          <a
            href={`#${CALENDAR_ANCHOR}`}
            data-calendar-link
            // Hidden on phones when the person left the calendar card off their phone list.
            className="text-accent-text inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold hover:underline max-md:[body:has([data-phone-off]_#overview-calendar)_&]:hidden"
          >
            {t("viewCalendar")}
            <ArrowRight aria-hidden className="size-4" />
          </a>
        ) : null}
      </div>
      {failed ? (
        <Alert tone="warning" className="my-2">
          {t("loadFailed")}
        </Alert>
      ) : null}
      {shown.length === 0 && !failed ? (
        <p className="text-muted-foreground py-6 text-sm">{t("empty")}</p>
      ) : (
        <ul aria-label={t("label")} className="mt-1 flex flex-col">
          {shown.map((i, index) => {
            const Icon = ICON[i.kind];
            return (
              <li
                key={i.key}
                data-plan={i.kind}
                className={cn("min-w-0", index >= PHONE_ROWS && "max-md:hidden")}
              >
                <Link
                  href={i.href}
                  className={cn(
                    "-mx-3 flex min-h-12 items-center gap-3 rounded-xl px-3 py-2.5 sm:gap-4",
                    i.kind === "event" ? "bg-warning-tint" : "hover:bg-surface-muted",
                  )}
                >
                  <span className="w-12 shrink-0 text-base font-semibold tabular-nums">
                    {i.time}
                  </span>
                  <Icon
                    aria-hidden
                    className={cn(
                      "size-5 shrink-0",
                      i.kind === "event" ? "text-warning" : "text-foreground",
                    )}
                  />
                  <span className="min-w-0 flex-1 text-[15px] font-semibold break-words">
                    {title(i)}
                  </span>
                  {i.kind === "check" && i.done ? (
                    <span
                      role="img"
                      aria-label={t("done")}
                      className="bg-success-tint text-success inline-flex size-7 shrink-0 items-center justify-center rounded-full"
                    >
                      <Check aria-hidden className="size-4" strokeWidth={3} />
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {items.length > PHONE_ROWS ? (
        <p className="text-muted-foreground pt-1 text-sm md:hidden">
          {t("more", { count: items.length - PHONE_ROWS })}
        </p>
      ) : null}
      {items.length > MAX_ROWS ? (
        <p className="text-muted-foreground pt-1 text-sm max-md:hidden">
          {t("more", { count: items.length - MAX_ROWS })}
        </p>
      ) : null}
    </Card>
  );
}
