import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/ui/feedback";
import { getWorkspace, isFrontline } from "@/core/tenancy";
import { getPropertyScope } from "@/core/properties";
import { londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import { StaffHome } from "@/components/staff-home/staff-home";
import { timeZone } from "@/i18n/request";
import { DASHBOARD_CARDS, type DashCtx } from "./_dashboard/registry";
import { parseMonth } from "./_dashboard/format";
import { SKELETON } from "./_dashboard/layout";
import { OverviewGrid } from "./_dashboard/grid";

function dayPeriod(date: Date): "morning" | "afternoon" | "evening" {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone }).format(date),
  );
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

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

  return (
    <OverviewGrid
      cards={cards}
      render={(card) => (
        <Suspense fallback={<Skeleton className={cn("w-full rounded-lg", SKELETON[card.key])} />}>
          <card.Card ctx={ctx} />
        </Suspense>
      )}
    />
  );
}
