import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/ui/feedback";
import { getWorkspace, isFrontline } from "@/core/tenancy";
import { getPropertyScope } from "@/core/properties";
import { londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import { StaffHome } from "@/components/staff-home/staff-home";
import { timeZone } from "@/i18n/request";
import { DASHBOARD_CARDS, type DashCard, type DashCtx } from "./_dashboard/registry";
import { parseMonth } from "./_dashboard/format";

function dayPeriod(date: Date): "morning" | "afternoon" | "evening" {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone }).format(date),
  );
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

/**
 * Below 768 px everything is one column: the navy hero, the urgent work (the Needs you now
 * card), the Manager Assistant card (after it, as on the phone board), then the list.
 */
const PHONE_ORDER: Record<DashCard["key"], string> = {
  header: "order-0",
  key_figures: "order-1",
  assistant: "order-2",
  needs_you_now: "order-3",
  today_glance: "order-4",
  food_safety: "order-5",
  calendar: "order-6",
  checks_week: "order-7",
  covers_week: "order-8",
  rooms_week: "order-9",
  more: "order-10",
};

/** The height each card will have, so streaming in does not shift the page. */
const SKELETON: Record<DashCard["key"], string> = {
  header: "h-16",
  assistant: "h-[132px]",
  key_figures: "h-[176px]",
  today_glance: "h-[150px]",
  checks_week: "h-[300px]",
  covers_week: "h-[300px]",
  rooms_week: "h-[320px]",
  needs_you_now: "h-[560px]",
  calendar: "h-[440px]",
  food_safety: "h-[440px]",
  more: "h-64",
};

export default async function DashboardPage({ params, searchParams }: PageProps<"/app/[orgSlug]">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  const t = await getTranslations("app.dashboard");

  // Frontline staff get their own phone-first home rather than the manager overview.
  if (isFrontline(workspace)) {
    const firstName = (workspace.user.fullName ?? "").split(" ")[0] || workspace.user.email || "";
    const greeting = (
      <div className="flex flex-col gap-1">
        <p className="eyebrow">{workspace.organisation.name}</p>
        <h1 className="text-4xl">
          <span className="font-light">
            {t("greetingLead", { period: t(`periods.${dayPeriod(new Date())}`) })}
          </span>{" "}
          <span className="font-extrabold">{firstName}</span>
        </h1>
      </div>
    );
    return <StaffHome ws={workspace} greeting={greeting} />;
  }

  const [scope, sp] = await Promise.all([getPropertyScope(workspace), searchParams]);
  const today = londonToday();
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) if (k !== "month" && typeof v === "string") query[k] = v;
  const ctx: DashCtx = { ws: workspace, scope, today, month: parseMonth(sp.month, today), query };
  const cards = DASHBOARD_CARDS.filter((c) => c.visible(ctx));
  const slot = (s: DashCard["slot"]) => cards.filter((c) => c.slot === s);

  const place = (card: DashCard, className?: string) => (
    <div
      key={card.key}
      className={cn("min-w-0 empty:hidden md:order-none", PHONE_ORDER[card.key], className)}
    >
      <Suspense fallback={<Skeleton className={cn("w-full rounded-lg", SKELETON[card.key])} />}>
        <card.Card ctx={ctx} />
      </Suspense>
    </div>
  );
  const pair = (main: DashCard[], side: DashCard[]) => {
    const both = [...main, ...side];
    if (both.length === 0) return null;
    return (
      <div
        className={cn(
          "contents md:grid md:grid-cols-1 md:gap-6",
          both.length === 2 && "xl:grid-cols-[minmax(0,2.15fr)_minmax(0,1fr)]",
        )}
      >
        {both.map((c) => place(c))}
      </div>
    );
  };
  const charts = slot("charts");

  return (
    // `relative isolate`: the header's landscape scene is placed against this grid and drawn
    // behind the first cards (from 768 px).
    <div className="relative isolate flex flex-col gap-6">
      {slot("head").map((c) => place(c))}
      {slot("assistant").map((c) => place(c))}
      {pair(slot("row1-main"), slot("row1-side"))}
      {charts.length ? (
        <div
          className={cn(
            "contents md:grid md:gap-6",
            charts.length > 1 ? "md:grid-cols-2" : "md:grid-cols-1",
            charts.length === 3 && "xl:grid-cols-3",
          )}
        >
          {charts.map((c, i) =>
            place(c, charts.length === 3 && i === 2 ? "md:col-span-2 xl:col-span-1" : undefined),
          )}
        </div>
      ) : null}
      {slot("wide").map((c) => place(c))}
      {pair(slot("row4-main"), slot("row4-side"))}
      {slot("more").map((c) => place(c))}
    </div>
  );
}
