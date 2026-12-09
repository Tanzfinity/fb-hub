import "server-only";
import { getTranslations } from "next-intl/server";
import { supabaseAuditStore } from "@/core/ai/audit";
import type { CopilotDeps, CopilotResult } from "@/core/ai/copilot";
import { levelForAutomation } from "@/core/ai/flags";
import { resolveDepartmentScope } from "@/core/ai/scope";
import { AnthropicProvider } from "@/core/ai/providers/anthropic";
import { assistantRegistry } from "@/core/ai/tools/assistant-registry";
import type { ActionContext, Translate } from "@/core/server-action";
import { formatDate } from "@/core/time";
import { getLogger } from "@/lib/log";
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
 * result into the assistant's answer shape. The person's workspace level and departments come
 * from the workspace when it carries them, otherwise from their own assignments (RLS).
 */

export async function copilotDeps(
  ctx: ActionContext,
  property: { id: string; name: string } | null,
  automation: AutomationLevel,
  today: string,
): Promise<CopilotDeps> {
  const { ws, supabase } = ctx;
  const dept = await resolveDepartmentScope(ws, supabase);
  return {
    scope: {
      organisationId: ws.organisation.id,
      userId: ws.user.id,
      membershipId: ws.membershipId,
      roleId: ws.role.id,
      permissions: ws.permissions,
      enabledModules: ws.enabledModules,
      assignedLocationIds: ws.assignedLocationIds,
      locationId: property?.id ?? null,
      today,
      workspaceLevel: dept.workspaceLevel,
      allDepartments: dept.allDepartments,
      departmentIds: dept.departmentIds,
      managedDepartmentIds: dept.managedDepartmentIds,
    },
    db: supabase,
    t: (await getTranslations("aiCore")) as unknown as Translate,
    audit: supabaseAuditStore(supabase, ws.organisation.id),
    // Staff-level people get exactly the staff tools; managers the operational ones as well.
    registry: assistantRegistry(dept.workspaceLevel),
    pack: {
      organisationName: ws.organisation.name,
      propertyName: property?.name ?? null,
      roleName: ws.role.name,
      today,
      workspaceLevel: dept.workspaceLevel,
      departmentNames: dept.departmentNames,
    },
    requestedLevel: levelForAutomation(automation),
    // Constructed only when the AI Core's gate allows a live call (src/core/ai/gate.ts).
    liveProvider: () => new AnthropicProvider(),
    log: getLogger().child({ organisationId: ws.organisation.id, area: "ai_core" }),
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

/**
 * Follow-up tasks for the urgent Action Centre items the Copilot read (draft level). Items
 * about people or incidents are named by kind only, as the Copilot saw them.
 */
export async function suggestionsFromCore(t: Translate, r: CopilotResult): Promise<Suggestion[]> {
  const ac = r.payloads.find((p) => p.tool === "action_centre_items" && p.status === "ok");
  const items = (ac?.data?.items ?? []) as {
    kind: string;
    severity: number;
    title: string | null;
    detail: string | null;
    masked?: boolean;
    link?: string;
  }[];
  const ai = (await getTranslations("aiCore")) as unknown as Translate;
  return items
    .filter((i) => i.severity === 1)
    .slice(0, MAX_SUGGESTIONS)
    .map((i) => {
      const title = i.masked || !i.title ? ai(`maskedItems.${i.kind}`) : i.title;
      return {
        key: `${i.kind}:${i.masked ? (i.link ?? "") : title}`,
        title: clip(t("copilot.followUp", { title }), 190),
        detail: i.detail ? clip(i.detail, 500) : null,
      };
    });
}
