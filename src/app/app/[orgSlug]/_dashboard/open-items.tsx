import "server-only";
import { cache, Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { getActionItems } from "@/components/action-centre/action-list";
import { Skeleton } from "@/components/ui/feedback";
import type { Workspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import { afterOtherCalls } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { scopeKey } from "./gates";
import type { DashCtx } from "./registry";
import { actionSummary } from "./shape";

/**
 * The person's Action Centre items for the Overview: one read, shared by every part that shows
 * them, and the page's last. It is the heaviest read on the small database (14 to 35 seconds
 * live on 22/12/2026), so the light ones go first and it runs on its own, as on the department
 * pages. Null when it could not be read.
 *
 * Await it only inside a part's own Suspense boundary: whatever stands beside it (the greeting,
 * other figures, buttons) must be on screen without it. slow-action-centre.test.tsx checks this.
 */
export const loadOpenItems = cache(async (ws: Workspace) => {
  await afterOtherCalls();
  return getActionItems(ws);
});

/**
 * The boundary for a part that waits for the items. Keyed on the property, so after a switch it
 * says it is checking again instead of holding the page with the last property's items.
 */
export function WaitForItems({
  ctx,
  fallback,
  children,
}: {
  ctx: DashCtx;
  fallback: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Suspense key={scopeKey(ctx.scope)} fallback={fallback}>
      {children}
    </Suspense>
  );
}

/** "Checking what needs you now…": the wait in words, never a number or "nothing". */
export async function Checking({ className }: { className?: string }) {
  const t = await getTranslations("app.dashboard");
  return (
    <span data-checking className={className}>
      {t("checkingItems")}
    </span>
  );
}

/** Empty rows the height of the real ones, so the page does not move when they arrive. */
export function PendingRows({ rows, className }: { rows: number; className: string }) {
  return Array.from({ length: rows }, (_, i) => (
    <div key={i} aria-hidden className={cn("flex items-center gap-3", className)}>
      <Skeleton className="size-9 shrink-0 rounded-[10px]" />
      <Skeleton className="h-4 w-full max-w-80" />
    </div>
  ));
}

/**
 * Tells screen readers once for the whole page: checking, then the count or that it could not be
 * loaded. The cards themselves are not live, so nothing is said three times.
 */
export function OpenItemsStatus({ ctx, className }: { ctx: DashCtx; className?: string }) {
  return (
    <div role="status" className={cn("sr-only", className)}>
      <WaitForItems ctx={ctx} fallback={<Checking />}>
        <OpenItemsSaid ctx={ctx} />
      </WaitForItems>
    </div>
  );
}

async function OpenItemsSaid({ ctx }: { ctx: DashCtx }) {
  const [items, t, ta] = await Promise.all([
    loadOpenItems(ctx.ws),
    getTranslations("app.dashboard.assistantCard"),
    getTranslations("actionCentre"),
  ]);
  if (!items) return ta("loadFailed");
  const { open } = actionSummary(items, ctx.scope.locationIds, nowMs());
  return t("summaryNeeds", { count: open.length });
}
