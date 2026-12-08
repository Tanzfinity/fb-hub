import "server-only";
import { getTranslations } from "next-intl/server";
import { supabaseAuditStore } from "@/core/ai/audit";
import type { CopilotDeps, CopilotResult } from "@/core/ai/copilot";
import { levelForAutomation } from "@/core/ai/flags";
import { AnthropicProvider } from "@/core/ai/providers/anthropic";
import { copilotRegistry } from "@/core/ai/tools/operational";
import type { ActionContext, Translate } from "@/core/server-action";
import { formatDate } from "@/core/time";
import {
  clip,
  MAX_SUGGESTIONS,
  type AutomationLevel,
  type Source,
  type Suggestion,
} from "./constants";

/**
 * The assistant's bridge to the Taventra AI Core: builds the Copilot's dependencies from the
 * signed-in person's workspace and session (never a service role), and turns an AI Core
 * result into the assistant's answer shape.
 */

export async function copilotDeps(
  ctx: ActionContext,
  property: { id: string; name: string } | null,
  automation: AutomationLevel,
  today: string,
): Promise<CopilotDeps> {
  const { ws, supabase } = ctx;
  return {
    scope: {
      organisationId: ws.organisation.id,
      userId: ws.user.id,
      permissions: ws.permissions,
      enabledModules: ws.enabledModules,
      assignedLocationIds: ws.assignedLocationIds,
      locationId: property?.id ?? null,
      today,
    },
    db: supabase,
    t: (await getTranslations("aiCore")) as unknown as Translate,
    audit: supabaseAuditStore(supabase, ws.organisation.id),
    registry: copilotRegistry(),
    pack: {
      organisationName: ws.organisation.name,
      propertyName: property?.name ?? null,
      roleName: ws.role.name,
      today,
    },
    requestedLevel: levelForAutomation(automation),
    // Constructed only when the flags, the key and the business's own setting all allow it.
    liveProvider: () => new AnthropicProvider(),
  };
}

export type CoreAnswerParts = {
  statements: { text: string; label: string; sources: string[] }[];
  sources: Source[];
  fallback: boolean;
};

/** Sources as links the person can open, labelled with what was read and for when. */
export async function coreAnswerParts(base: string, r: CopilotResult): Promise<CoreAnswerParts> {
  const t = (await getTranslations("aiCore")) as unknown as Translate;
  const sources: Source[] = r.sources.map((s) => {
    const name = t(`sourceNames.${s.name}`);
    const period = s.period
      ? s.period.from === s.period.to
        ? formatDate(s.period.from)
        : t("sourcePeriod", { from: formatDate(s.period.from), to: formatDate(s.period.to) })
      : null;
    return {
      id: s.id,
      title: [name, period].filter(Boolean).join(" · "),
      href: `${base}${s.path ?? ""}`,
    };
  });
  return { statements: r.statements, sources, fallback: r.fallback };
}

/** Follow-up tasks for the urgent Action Centre items the Copilot read (draft level). */
export function suggestionsFromCore(t: Translate, r: CopilotResult): Suggestion[] {
  const ac = r.payloads.find((p) => p.tool === "action_centre_items" && p.status === "ok");
  const items = (ac?.data?.items ?? []) as {
    kind: string;
    severity: number;
    title: string;
    detail: string;
  }[];
  return items
    .filter((i) => i.severity === 1)
    .slice(0, MAX_SUGGESTIONS)
    .map((i) => ({
      key: `${i.kind}:${i.title}`,
      title: clip(t("copilot.followUp", { title: i.title }), 190),
      detail: i.detail ? clip(i.detail, 500) : null,
    }));
}
