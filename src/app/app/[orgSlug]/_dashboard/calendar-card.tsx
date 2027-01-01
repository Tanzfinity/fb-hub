import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { DashCtx } from "./registry";
import { buildCalendarMonth } from "./calendar-month";
import { CALENDAR_ANCHOR, WEEKDAY_HEADS } from "./format";
import { scopeKey } from "./gates";
import { CalendarMonth } from "./calendar-view";

/**
 * Events and approved leave for a month, with the chosen day's list. The first month comes
 * with the page (from `?month=`); other months load on their own through an action.
 */
export async function CalendarCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today, month } = ctx;
  const [t, view] = await Promise.all([
    getTranslations("app.dashboard.calendar"),
    buildCalendarMonth(ws, scope, today, month),
  ]);
  if (!view) return null;

  return (
    // Today's Plan links here ("View calendar"); scroll-margin keeps the title clear of the top bar.
    <Card id={CALENDAR_ANCHOR} className="h-full scroll-mt-24">
      <CardHeader
        className="pb-2"
        action={
          <ul className="text-muted-foreground flex gap-3 text-xs">
            {view.showEvents ? (
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="bg-primary size-2.5 rounded-xs" />
                {t("events")}
              </li>
            ) : null}
            {view.showLeave ? (
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="bg-tint-foreground size-2.5 rounded-full" />
                {t("leave")}
              </li>
            ) : null}
          </ul>
        }
      >
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {/* Keyed on the scope: a property switch drops any month still loading for the old one. */}
        <CalendarMonth
          key={scopeKey(scope)}
          initial={view}
          orgSlug={ws.organisation.slug}
          query={ctx.query}
          weekdays={WEEKDAY_HEADS}
          labels={{
            previous: t("previous"),
            next: t("next"),
            thisMonth: t("thisMonth"),
            loading: t("loading"),
            loadFailed: t("loadFailed"),
          }}
        />
      </CardContent>
    </Card>
  );
}
