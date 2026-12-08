import { getTranslations } from "next-intl/server";
import { ArrowRight, Sparkles } from "lucide-react";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { AiLabel } from "@/components/assistant/ai-label";
import { AI_SURFACE } from "@/components/assistant/assistant-panel";
import { getActionItems } from "@/components/action-centre/action-list";
import { nowMs } from "@/core/time";
import { cn } from "@/lib/utils";
import type { DashCtx } from "./registry";
import { loadApprovals } from "./data";
import { gates } from "./gates";
import { actionSummary } from "./shape";

/**
 * The Manager Assistant card (approved boards, 08/12/2026), shown when the Assistant is in the
 * person's menu. The assistant surface (soft mint, gradient edge) with the board's waves, the
 * spark, the AI chip and the Practice mode label. Its summary is built from real counts the
 * overview already loads (the Needs you now items, and approvals for people who approve; both
 * request-cached). "Open Briefing" goes to Briefings when the person has that page, beside the
 * Ask Manager Assistant entry; otherwise the card opens the Assistant. No microphone: voice
 * is a later stage (recorded deviation).
 */
export async function ManagerAssistantCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope } = ctx;
  const t = await getTranslations("app.dashboard.assistantCard");
  const td = await getTranslations("app.dashboard");
  const ta = await getTranslations("assistant");
  const base = `/app/${ws.organisation.slug}`;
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

  const ask = (
    <Button variant="assistant" asChild className="min-h-11">
      <Link href={`${base}/assistant`}>
        <Sparkles aria-hidden className="size-4!" />
        {briefing ? td("askAssistant") : t("openAssistant")}
        <AiLabel label={ta("aiLabel")} />
      </Link>
    </Button>
  );

  return (
    <section
      aria-labelledby="overview-assistant-title"
      className={cn(
        "shadow-card relative isolate flex flex-col gap-4 overflow-hidden p-4 sm:p-5 lg:flex-row lg:items-center lg:gap-6 lg:px-6",
        AI_SURFACE,
        "md:rounded-[24px]",
      )}
    >
      <svg
        viewBox="0 0 640 120"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
        className="pointer-events-none absolute right-0 bottom-0 -z-10 h-28 w-3/5 lg:h-full lg:w-1/2"
      >
        <path d="M90 120C220 70 330 20 460 30s140 30 180-10v100z" className="fill-ai-wave-1" />
        <path d="M220 120c120-40 220-70 300-60s90 20 120 0v60z" className="fill-ai-wave-2" />
      </svg>
      <div className="flex min-w-0 flex-1 items-start gap-4 lg:items-center lg:gap-5">
        <span className="bg-surface text-accent-text ring-surface-muted inline-flex size-12 shrink-0 items-center justify-center rounded-full ring-[5px] md:size-16 md:ring-[6px]">
          <Sparkles aria-hidden className="size-6 md:size-7" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="overview-assistant-title"
              className="text-[17px] font-semibold tracking-[-0.01em] md:text-2xl"
            >
              {t("title")}
            </h2>
            <AiLabel label={ta("aiLabel")} />
            <span className="bg-tint text-tint-foreground rounded-full px-2.5 py-0.5 text-xs font-bold">
              {ta("modePractice")}
            </span>
          </div>
          <p className="text-foreground mt-1 text-sm leading-relaxed md:text-[15px]">
            {sentences.join(" ")}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {briefing ? (
          <>
            <Button variant="ink" size="lg" asChild className="min-h-11 rounded-[14px]">
              <Link href={`${base}/briefings`}>
                {t("openBriefing")}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
            {ask}
          </>
        ) : (
          ask
        )}
      </div>
    </section>
  );
}
