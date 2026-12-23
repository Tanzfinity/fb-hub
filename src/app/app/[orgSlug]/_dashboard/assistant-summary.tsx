import { getTranslations } from "next-intl/server";
import { nowMs } from "@/core/time";
import type { DashCtx } from "./registry";
import { loadApprovals } from "./data";
import { gates } from "./gates";
import { Checking, loadOpenItems, WaitForItems } from "./open-items";
import { actionSummary } from "./shape";

/**
 * The Manager Assistant's short summary, built from real counts the Overview already loads (the
 * Needs you now items, and approvals for people who approve; both request-cached). Shared by the
 * desktop hero and the Manager Assistant card so they say the same thing. It waits for the items
 * on its own, so the greeting and buttons beside it never do.
 */
export function AssistantSummary({ ctx }: { ctx: DashCtx }) {
  return (
    // Two lines high: the summary's usual length from 768 px.
    <WaitForItems ctx={ctx} fallback={<Checking className="block min-h-12" />}>
      <Sentences ctx={ctx} />
    </WaitForItems>
  );
}

async function Sentences({ ctx }: { ctx: DashCtx }) {
  const { ws, scope } = ctx;
  const [t, items, approvals] = await Promise.all([
    getTranslations("app.dashboard.assistantCard"),
    loadOpenItems(ws),
    loadApprovals(ws),
  ]);
  // Only people with the Briefings page are offered a briefing.
  const briefing = gates.briefings(ws);
  if (!items) return briefing ? t("fallback") : t("offerAsk");
  return [
    t("summaryNeeds", { count: actionSummary(items, scope.locationIds, nowMs()).open.length }),
    ...(approvals.data !== null ? [t("summaryApprovals", { count: approvals.data })] : []),
    briefing ? t("offerBriefing") : t("offerAsk"),
  ].join(" ");
}
