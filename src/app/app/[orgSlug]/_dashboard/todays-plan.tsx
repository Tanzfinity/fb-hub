import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Alert } from "@/components/ui/feedback";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { TintBox } from "@/components/ui/tint-box";
import { cn } from "@/lib/utils";
import type { DashCtx } from "./registry";
import { loadChecksToday, loadEventsToday, loadShiftsToday } from "./data";
import { gates } from "./gates";
import { todaysPlan, type PlanItem } from "./plan";
import { CALENDAR_ANCHOR } from "./format";

/** At most this many rows; "See more (n)" opens Today for the rest (landing style, 13/12/2026). */
const MAX_ROWS = 3;
/** Rows on phones (board APP5). */
const PHONE_ROWS = 2;

/**
 * Today's Plan (approved boards, 08/12/2026): today's timed items that the Overview already
 * loads (checks due, events with their covers, shift starts), in time order. "View calendar"
 * goes to the calendar on Home, shown only to people who have that calendar.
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
          {i.title}{" "}
          <span className="text-muted-foreground">{t("eventGuests", { count: i.guests })}</span>
        </>
      );
    return (
      <>
        {i.title}
        {i.where ? <span className="text-muted-foreground"> ({i.where})</span> : null}
      </>
    );
  };

  return (
    <TintBox
      heading="h2"
      title={t("title")}
      tone="cream"
      action={
        calendar ? (
          <Link
            href={`${base}#${CALENDAR_ANCHOR}`}
            data-calendar-link
            className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
          >
            {t("viewCalendar")}
          </Link>
        ) : undefined
      }
    >
      {failed ? (
        <div className="border-border border-t px-5 py-3">
          <Alert tone="warning">{t("loadFailed")}</Alert>
        </div>
      ) : null}
      {shown.length === 0 && !failed ? (
        <p className="border-border text-muted-foreground border-t px-5 py-2.5">{t("empty")}</p>
      ) : (
        <ul aria-label={t("label")} className="divide-border border-border divide-y border-t">
          {shown.map((i, n) => (
            <li
              key={i.key}
              data-plan={i.kind}
              className={cn("min-w-0", n >= PHONE_ROWS && "max-md:hidden")}
            >
              <Link
                href={i.href}
                className="hover:bg-surface-muted flex min-h-11 items-center gap-3 px-5 py-2.5 focus-visible:outline-offset-[-3px]"
              >
                <span className="w-12 shrink-0 font-bold tabular-nums">{i.time}</span>
                <span className="min-w-0 flex-1 break-words">{title(i)}</span>
                {i.kind === "check" && i.done ? (
                  <span className="text-muted-foreground shrink-0">{t("done")}</span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {[
        { at: Math.min(shown.length, PHONE_ROWS), className: "md:hidden" },
        { at: shown.length, className: "max-md:hidden" },
      ].map((m) => (
        <SeeMoreLink
          key={m.className}
          href={`${base}/today`}
          total={items.length}
          shown={m.at}
          className={cn("border-border self-stretch border-t px-5", m.className)}
        />
      ))}
    </TintBox>
  );
}
