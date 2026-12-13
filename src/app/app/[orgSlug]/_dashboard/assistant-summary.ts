import { getTranslations } from "next-intl/server";
import { getActionItems } from "@/components/action-centre/action-list";
import { nowMs } from "@/core/time";
import type { DashCtx } from "./registry";
import { loadApprovals } from "./data";
import { gates } from "./gates";
import { actionSummary } from "./shape";

/**
 * The Manager Assistant's short summary, built from real counts the Overview already loads (the
 * Needs you now items, and approvals for people who approve; both request-cached). Shared by the
 * desktop hero and the phone's Manager Assistant card so they say the same thing.
 */
export async function assistantSummary(ctx: DashCtx): Promise<{
  sentences: string[];
  /** The person has the Briefings page, so "Open Briefing" is offered. */
  briefing: boolean;
}> {
  const { ws, scope } = ctx;
  const t = await getTranslations("app.dashboard.assistantCard");
  const [items, approvals] = await Promise.all([getActionItems(ws), loadApprovals(ws)]);
  const briefing = gates.briefings(ws);
  const sentences: string[] = [];
  if (items) {
    sentences.push(
      t("summaryNeeds", { count: actionSummary(items, scope.locationIds, nowMs()).open.length }),
    );
    if (approvals.data !== null) sentences.push(t("summaryApprovals", { count: approvals.data }));
    sentences.push(briefing ? t("offerBriefing") : t("offerAsk"));
  } else {
    // Only people with the Briefings page are offered a briefing.
    sentences.push(briefing ? t("fallback") : t("offerAsk"));
  }
  return { sentences, briefing };
}
